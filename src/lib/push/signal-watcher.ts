import {
  buildEntryAlerts,
  buildRuleBtLookup,
  evaluateClosedBarFire,
  evaluateDeskEntryFire,
  hasDistinctLevels,
  ENTRY_ALERT_COOLDOWN_MS,
  resolveOppositeEntryAlerts,
  sidesBlockedByOpenFloats,
  type EntryAlert,
  type RuleBtSnapshot,
} from "@/lib/alerts";
import { ensureAnalysisStoreHydrated } from "@/lib/analysis/server-store";
import type { RuleId } from "@/lib/signals";
import { fetchUsdJpyOhlcv } from "@/lib/data/fetch-ohlcv";
import {
  tickPaperManagement,
  type SignalFrozenFill,
} from "@/lib/paper/auto-entry";
import { resolveLiveQuote } from "@/lib/providers";
import {
  DESK_OHLCV_INTERVAL,
  DESK_OHLCV_RANGE,
} from "@/lib/realtime/config";
import {
  barsForLiveEval,
  intervalBarSeconds,
} from "@/lib/realtime/apply-live-mark";
import {
  evaluateMultiTfSignals,
  fetchSignalWatchBars,
  getRuleSetForInterval,
  type MultiTfBars,
} from "@/lib/signals";
import { canFireSignals } from "@/lib/realtime/market-hours";
import { loadFloatingPnlState } from "./floating-pnl-store";
import { sendPushToAll } from "./send";
import {
  canAnnounceServer,
  hasServerNotice,
  listServerNotices,
  markAnnouncedServer,
  prependServerNotice,
  type ServerSignalNotice,
} from "./server-notices";
import { saveWatchStatus } from "./watch-status";

/** Server-side signal poll — works even when no browser tab is open. */
export const SIGNAL_WATCH_MS = 60_000;

/**
 * Dense closed-app tick: desk 1m entry fire + floating/fixed PnL.
 * Matches open-desk EntryAlerts cadence (~30s OHLCV poll), not only the
 * multi-TF full scan (~5 min inside keepalive).
 */
export const FLOATING_PNL_WATCH_MS = 15_000;

const g = globalThis as typeof globalThis & {
  __enmyakuSignalWatcher?: {
    started: boolean;
    timer: ReturnType<typeof setInterval> | null;
    mtmTimer: ReturnType<typeof setInterval> | null;
  };
};

function state() {
  if (!g.__enmyakuSignalWatcher) {
    g.__enmyakuSignalWatcher = {
      started: false,
      timer: null,
      mtmTimer: null,
    };
  }
  return g.__enmyakuSignalWatcher;
}

function formatYen(n: number): string {
  const rounded = Math.round(n);
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${Math.abs(rounded).toLocaleString("ja-JP")}円`;
}

/** Durable side cooldown — survives cold wake when in-memory map is empty. */
function recentSideAnnounced(
  notices: ServerSignalNotice[],
  side: ServerSignalNotice["side"],
  now: number,
): boolean {
  return notices.some(
    (n) => n.side === side && now - n.receivedAt < ENTRY_ALERT_COOLDOWN_MS,
  );
}

async function pushSignalFreezes(
  frozen: SignalFrozenFill[],
): Promise<number> {
  let pushed = 0;
  for (const c of frozen) {
    const label = c.reason === "tp" ? "利確" : "損切";
    const result = await sendPushToAll({
      title: `マネーゲーム — ${label}（シグナル）`,
      body: `${formatYen(c.pnl)} · ${c.title} · 固定仮損益へ反映`,
      url: "/#fixed-pnl",
      tag: `freeze:${c.noticeId}:${c.reason}`,
    });
    pushed += result.sent;
  }
  return pushed;
}

export type SignalTickResult = {
  fired: number;
  pushed: number;
  paperOpened: number;
  paperClosed: number;
  fixedUpserted: number;
  floatingSignals: number;
  floatingPositions: number;
  mark: number | null;
  intervals: string[];
  mtmOnly?: boolean;
  /** Hints seen before chartConfirms / announce gates (diagnostics). */
  hintsSeen?: number;
  /** Alerts that passed chartConfirms (diagnostics). */
  alertsBuilt?: number;
  /** Proof: shared desk-fire path id (open EntryAlerts uses the same helper). */
  firePath?: "desk1m-shared" | "multi-tf";
  /** Proof: alert fingerprints written/attempted this tick. */
  alertIds?: string[];
  tipRange?: number;
  tipFlat?: boolean;
  usedClosedBarConfirm?: boolean;
  /** Server notices after announce (floating source). */
  noticesAfter?: number;
  settleDeferred?: boolean;
};

async function persistWatchHeartbeat(
  result: Pick<
    SignalTickResult,
    "fired" | "fixedUpserted" | "paperOpened" | "paperClosed" | "mark"
  >,
) {
  await saveWatchStatus({
    fired: result.fired,
    fixedUpserted: result.fixedUpserted,
    paperOpened: result.paperOpened,
    paperClosed: result.paperClosed,
    mark: result.mark,
  }).catch(() => {});
}

type AnnounceStats = {
  fired: number;
  pushed: number;
  hintsSeen: number;
  alertsBuilt: number;
};

/**
 * Persist + push entry alerts (shared by full multi-TF and dense 1m paths).
 * Same-tick buy+sell and alerts opposite an open float are collapsed first.
 */
async function announceAlerts(
  alertsByInterval: Array<{ interval: string; alerts: EntryAlert[] }>,
): Promise<AnnounceStats> {
  if (!alertsByInterval.some((a) => a.alerts.length > 0)) {
    return { fired: 0, pushed: 0, hintsSeen: 0, alertsBuilt: 0 };
  }
  const existingNotices = await listServerNotices();
  const floating = await loadFloatingPnlState();
  const blockedSides = sidesBlockedByOpenFloats(floating?.signals ?? []);
  const flat = alertsByInterval
    .flatMap(({ interval, alerts }) => alerts.map((alert) => ({ interval, alert })))
    .filter(({ alert }) => hasDistinctLevels(alert));
  const ruleBtLookup = await deskRuleBtLookup();
  const resolved = resolveOppositeEntryAlerts(
    flat.map((row) => row.alert),
    { blockedSides, ruleBtLookup },
  );
  const keepIds = new Set(resolved.map((a) => a.id));
  const candidates = flat.filter((row) => keepIds.has(row.alert.id));

  const knownIds = new Set(existingNotices.map((n) => n.id));
  const now = Date.now();
  let fired = 0;
  let pushed = 0;
  const alertsBuilt = resolved.length;

  // One winning side for this tick — also block the opposite after first fire
  // so multi-interval batches cannot reintroduce the other direction.
  let firedSide: EntryAlert["side"] | null = null;

  for (const { interval, alert } of candidates) {
    if (firedSide && alert.side !== firedSide) continue;

    const sideKey = `side:${interval}:${alert.side}`;
    const alertKey = `${interval}:${alert.id}`;

    if (knownIds.has(alert.id) || (await hasServerNotice(alert.id))) {
      knownIds.add(alert.id);
      continue;
    }
    if (recentSideAnnounced(existingNotices, alert.side, now)) continue;
    if (!canAnnounceServer(alertKey) || !canAnnounceServer(sideKey)) continue;
    markAnnouncedServer(alertKey);
    markAnnouncedServer(sideKey);

    // Entry moment with app closed: durable notice + push (no paper fill).
    await prependServerNotice(alert);
    knownIds.add(alert.id);
    existingNotices.unshift({
      id: alert.id,
      side: alert.side,
      labelJa: alert.labelJa,
      title: alert.title,
      entryPrice: alert.entryPrice,
      takeProfit: alert.takeProfit,
      stopLoss: alert.stopLoss,
      rewardR: alert.rewardR,
      strength: alert.strength,
      reasons: alert.reasons,
      at: alert.at,
      receivedAt: now,
    });
    fired += 1;
    firedSide = alert.side;

    const result = await sendPushToAll({
      title: `マネーゲーム — ${alert.labelJa}エントリー（${interval}）`,
      body: `入 ${alert.entryPrice.toFixed(3)} / 利確 ${alert.takeProfit.toFixed(3)} / 損切 ${alert.stopLoss.toFixed(3)}（${alert.rewardR}R）`,
      url: "/#notices",
      tag: alertKey,
    });
    pushed += result.sent;
  }

  return { fired, pushed, hintsSeen: 0, alertsBuilt };
}

/** Desk 1m rule set: prefer analysis-promoted active set (open-desk parity). */
async function desk1mRuleSet() {
  const store = await ensureAnalysisStoreHydrated();
  if (store.promotedCount > 0) return store.activeRuleSet;
  return getRuleSetForInterval(DESK_OHLCV_INTERVAL);
}

/** Latest BT ranking for opposite-side WR → return → score picks. */
async function deskRuleBtLookup(): Promise<
  Map<RuleId, RuleBtSnapshot> | undefined
> {
  const store = await ensureAnalysisStoreHydrated();
  const ranked = store.lastResult?.ranked;
  if (!ranked || ranked.length === 0) return undefined;
  return buildRuleBtLookup(ranked, store.activeRuleSet);
}

type Desk1mFireResult = AnnounceStats & {
  firePath: "desk1m-shared";
  alertIds: string[];
  tipRange: number;
  tipFlat: boolean;
  usedClosedBarConfirm: boolean;
  noticesAfter: number;
};

/**
 * Dense 1m entry fire — **same** `evaluateDeskEntryFire` helper as open
 * EntryAlerts (TradingDesk). Writes server notices + push (closed path).
 */
/** 1m alerts from the forming bar, else from the bar that just closed. */
async function desk1mAlerts() {
  const payload = await fetchUsdJpyOhlcv(DESK_OHLCV_RANGE, DESK_OHLCV_INTERVAL);
  // Never announce signals computed from generated sample prices.
  if (payload.bars.length < 40 || payload.source === "sample") return null;
  const quote = await resolveLiveQuote();
  if (!canFireSignals(quote, payload.bars, DESK_OHLCV_INTERVAL)) return null;
  const ruleSet = await desk1mRuleSet();
  const opts = {
    bars: payload.bars,
    quote,
    interval: DESK_OHLCV_INTERVAL,
    ruleSet,
    ruleBtLookup: await deskRuleBtLookup(),
  };
  const fire = evaluateDeskEntryFire(opts);
  if (fire.bars.length < 40) return null;
  if (fire.alerts.length > 0) return fire;
  const closed = evaluateClosedBarFire(opts);
  if (closed.alerts.length === 0) return fire;
  return { ...fire, hints: [...fire.hints, ...closed.hints], alerts: closed.alerts, usedClosedBarConfirm: true };
}

async function tickDesk1mFire(skip = false): Promise<Desk1mFireResult> {
  const empty = (): Desk1mFireResult => ({
    fired: 0,
    pushed: 0,
    hintsSeen: 0,
    alertsBuilt: 0,
    firePath: "desk1m-shared",
    alertIds: [],
    tipRange: 0,
    tipFlat: true,
    usedClosedBarConfirm: false,
    noticesAfter: 0,
  });

  if (skip) return empty();
  const fire = await desk1mAlerts();
  if (!fire) return empty();

  const announced = await announceAlerts([
    { interval: DESK_OHLCV_INTERVAL, alerts: fire.alerts },
  ]);
  const noticesAfter = (await listServerNotices()).length;
  return {
    ...announced,
    hintsSeen: fire.hints.length,
    firePath: "desk1m-shared",
    alertIds: fire.alerts.map((a) => a.id),
    tipRange: fire.tipRange,
    tipFlat: fire.tipFlat,
    usedClosedBarConfirm: fire.usedClosedBarConfirm,
    noticesAfter,
  };
}

/**
 * Dense closed-app path: desk 1m fire (EntryAlerts parity) + MTM / TP-SL.
 * Keepalive densify calls this every ~30s; full multi-TF remains on tickSignalWatch.
 */
const q = globalThis as typeof globalThis & {
  __enmyakuTickQueue?: Promise<unknown>;
  __enmyakuTickPending?: Set<string>;
  __enmyakuSettling?: Promise<void>;
  __enmyakuSettledAt?: number;
};

/** Runs ticks one at a time in this process so timers and cron never overlap. */
function serial<T>(run: () => Promise<T>): Promise<T> {
  const next = (q.__enmyakuTickQueue ?? Promise.resolve()).then(run, run);
  q.__enmyakuTickQueue = next.catch(() => {});
  return next;
}

function timerTick(name: string, run: () => Promise<unknown>) {
  const pending = (q.__enmyakuTickPending ??= new Set());
  if (pending.has(name)) return;
  pending.add(name);
  void run().catch(() => {}).finally(() => pending.delete(name));
}

export function tickFloatingPnl(): Promise<SignalTickResult> {
  return serial(runFloatingPnl);
}

export function tickSignalWatch(): Promise<SignalTickResult> {
  return serial(runSignalWatch);
}

async function runFloatingPnl(): Promise<SignalTickResult> {
  let managed = await tickPaperManagement();
  const fire = await tickDesk1mFire(managed.settleDeferred === true);
  if (fire.fired > 0) {
    const again = await tickPaperManagement();
    managed = {
      ...again,
      signalFrozen: [...managed.signalFrozen, ...again.signalFrozen],
      fixedUpserted: managed.fixedUpserted + again.fixedUpserted,
    };
  }
  const freezePushed = await pushSignalFreezes(managed.signalFrozen);
  const result: SignalTickResult = {
    fired: fire.fired,
    pushed: fire.pushed + freezePushed,
    paperOpened: 0,
    paperClosed: managed.signalFrozen.length,
    fixedUpserted: managed.fixedUpserted,
    floatingSignals: managed.floating?.signals.length ?? 0,
    floatingPositions: 0,
    mark: managed.mark,
    settleDeferred: managed.settleDeferred === true,
    intervals: [DESK_OHLCV_INTERVAL],
    mtmOnly: true,
    hintsSeen: fire.hintsSeen,
    alertsBuilt: fire.alertsBuilt,
    firePath: fire.firePath,
    alertIds: fire.alertIds,
    tipRange: fire.tipRange,
    tipFlat: fire.tipFlat,
    usedClosedBarConfirm: fire.usedClosedBarConfirm,
    noticesAfter: fire.noticesAfter,
  };
  await persistWatchHeartbeat(result);
  return result;
}

/** Leaves room for settlement inside the cron caller's 30 second limit. */
const SCAN_BUDGET_MS = 12_000;

function within<T>(job: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([job.catch(() => fallback), late]).finally(() => clearTimeout(timer));
}

async function runSignalWatch(): Promise<SignalTickResult> {
  const [all, quote, ruleBtLookup, desk] = await Promise.all([
    within(fetchSignalWatchBars(), SCAN_BUDGET_MS, [] as MultiTfBars[]),
    resolveLiveQuote(),
    deskRuleBtLookup(),
    within(desk1mAlerts(), SCAN_BUDGET_MS, null),
  ]);
  const series = all.filter((s) => s.source !== "sample");
  // `series` still reports available data to cron while the market is closed.
  const live = series.filter((s) => canFireSignals(quote, s.bars, s.interval));
  const hints = evaluateMultiTfSignals(live);
  const hintsSeen = hints.length + (desk?.hints.length ?? 0);
  const byInterval = new Map<string, typeof hints>();
  for (const h of hints) {
    const key = h.interval ?? "unknown";
    const list = byInterval.get(key) ?? [];
    list.push(h);
    byInterval.set(key, list);
  }

  const alertsByInterval: Array<{ interval: string; alerts: EntryAlert[] }> =
    [];
  if (desk && desk.alerts.length > 0) {
    alertsByInterval.push({ interval: DESK_OHLCV_INTERVAL, alerts: desk.alerts });
  }
  for (const pack of live) {
    const interval = pack.interval;
    const tfHints = byInterval.get(interval) ?? [];
    if (pack.bars.length < 30) continue;
    const barSec = intervalBarSeconds(interval);
    const bars = barsForLiveEval(pack.bars, quote, barSec, interval);
    if (bars.length < 30) continue;
    const mark =
      quote && Number.isFinite(quote.mid) && quote.mid > 0
        ? quote.mid
        : (bars[bars.length - 1]?.close ?? 0);
    let alerts = buildEntryAlerts(tfHints, bars, mark, {
      allowClosedBarConfirm: true,
      ruleBtLookup,
    });
    if (alerts.length === 0) {
      alerts = evaluateClosedBarFire({
        bars: pack.bars,
        quote,
        interval,
        ruleSet: getRuleSetForInterval(interval),
        ruleBtLookup,
      }).alerts;
    }
    if (alerts.length > 0) alertsByInterval.push({ interval, alerts });
  }

  // Settle first, so positions closed during a gap no longer block entries.
  let managed = await tickPaperManagement();
  const announced = managed.settleDeferred
    ? { fired: 0, pushed: 0, hintsSeen: 0, alertsBuilt: 0 }
    : await announceAlerts(alertsByInterval);
  const alertIds = alertsByInterval.flatMap(({ alerts }) =>
    alerts.map((a) => a.id),
  );
  if (announced.fired > 0) {
    const again = await tickPaperManagement();
    managed = {
      ...again,
      signalFrozen: [...managed.signalFrozen, ...again.signalFrozen],
      fixedUpserted: managed.fixedUpserted + again.fixedUpserted,
    };
  }
  const freezePushed = await pushSignalFreezes(managed.signalFrozen);
  const noticesAfter = (await listServerNotices()).length;

  const result: SignalTickResult = {
    fired: announced.fired,
    pushed: announced.pushed + freezePushed,
    paperOpened: 0,
    paperClosed: managed.signalFrozen.length,
    fixedUpserted: managed.fixedUpserted,
    floatingSignals: managed.floating?.signals.length ?? 0,
    floatingPositions: 0,
    mark: managed.mark,
    settleDeferred: managed.settleDeferred === true,
    intervals: series.map((s) => s.interval),
    hintsSeen,
    alertsBuilt: announced.alertsBuilt,
    firePath: "multi-tf",
    alertIds,
    noticesAfter,
  };

  await persistWatchHeartbeat(result);
  return result;
}

/** Server-side settlement only, at most once per `maxAgeMs`. */
export function settleIfStale(maxAgeMs: number): Promise<void> {
  const now = Date.now();
  if (q.__enmyakuSettling) return q.__enmyakuSettling;
  if (now - (q.__enmyakuSettledAt ?? 0) < maxAgeMs) return Promise.resolve();
  q.__enmyakuSettledAt = now;
  q.__enmyakuSettling = serial(async () => {
    const managed = await tickPaperManagement();
    await pushSignalFreezes(managed.signalFrozen);
  })
    .catch(() => {})
    .finally(() => {
      q.__enmyakuSettling = undefined;
    });
  return q.__enmyakuSettling;
}

export function startSignalWatcher() {
  const s = state();
  if (s.started) return;
  s.started = true;

  // First tick shortly after boot (avoid competing with analysis cold start)
  setTimeout(() => {
    timerTick("full", tickSignalWatch);
  }, 8_000);

  s.timer = setInterval(() => {
    timerTick("full", tickSignalWatch);
  }, SIGNAL_WATCH_MS);

  // Dense 1m fire + MTM so closed-app notices match open-desk poll cadence.
  setTimeout(() => {
    timerTick("light", tickFloatingPnl);
  }, 12_000);
  s.mtmTimer = setInterval(() => {
    timerTick("light", tickFloatingPnl);
  }, FLOATING_PNL_WATCH_MS);
}
