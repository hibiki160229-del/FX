import { buildEntryAlerts } from "@/lib/alerts";
import { ENTRY_ALERT_COOLDOWN_MS } from "@/lib/alerts";
import {
  tickPaperManagement,
  type SignalFrozenFill,
} from "@/lib/paper/auto-entry";
import {
  collectMultiTfHints,
  type MultiTfBars,
} from "@/lib/signals";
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
 * Denser open MTM / TP-SL tick — floating シグナル仮損益 refresh without
 * waiting for the full signal scan.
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

function barsForHint(
  series: MultiTfBars[],
  interval: string | undefined,
): MultiTfBars | undefined {
  if (!interval) return series[0];
  return series.find((s) => s.interval === interval) ?? series[0];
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

/**
 * Lightweight always-on path: live mid → notice TP/SL fixed + floating PnL.
 * Used by densified keepalive while the process is warm after a full scan.
 */
export async function tickFloatingPnl(): Promise<SignalTickResult> {
  const managed = await tickPaperManagement();
  const freezePushed = await pushSignalFreezes(managed.signalFrozen);
  const result: SignalTickResult = {
    fired: 0,
    pushed: freezePushed,
    paperOpened: 0,
    paperClosed: managed.signalFrozen.length,
    fixedUpserted: managed.fixedUpserted,
    floatingSignals: managed.floating?.signals.length ?? 0,
    floatingPositions: 0,
    mark: managed.mark,
    intervals: [],
    mtmOnly: true,
  };
  await persistWatchHeartbeat(result);
  return result;
}

export async function tickSignalWatch(): Promise<SignalTickResult> {
  const { series, hints } = await collectMultiTfHints();
  let fired = 0;
  let pushed = 0;

  // Durable guards — in-memory cooldown alone is wiped on every cold wake
  // (Cursor idle sleep → keepalive), which would re-push and rewrite receivedAt.
  const existingNotices = await listServerNotices();
  const knownIds = new Set(existingNotices.map((n) => n.id));
  const now = Date.now();

  if (series.length > 0 && hints.length > 0) {
    // Build entry alerts per TF so chart-confirm uses that TF's bars.
    // Includes desk 1m (SIGNAL_WATCH_TFS) — same pack EntryAlerts uses when open.
    const byInterval = new Map<string, typeof hints>();
    for (const h of hints) {
      const key = h.interval ?? "unknown";
      const list = byInterval.get(key) ?? [];
      list.push(h);
      byInterval.set(key, list);
    }

    for (const [interval, tfHints] of byInterval) {
      const pack = barsForHint(series, interval);
      if (!pack || pack.bars.length < 30) continue;
      const mark = pack.bars[pack.bars.length - 1]?.close ?? 0;
      const alerts = buildEntryAlerts(tfHints, pack.bars, mark);

      for (const alert of alerts) {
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

        const result = await sendPushToAll({
          title: `マネーゲーム — ${alert.labelJa}エントリー（${interval}）`,
          body: `入 ${alert.entryPrice.toFixed(3)} / 利確 ${alert.takeProfit.toFixed(3)} / 損切 ${alert.stopLoss.toFixed(3)}（${alert.rewardR}R）`,
          url: "/#notices",
          tag: alertKey,
        });
        pushed += result.sent;
      }
    }
  }

  // Notice-side floating/fixed PnL (+ TP/SL freeze push) even on quiet ticks.
  const managed = await tickPaperManagement();
  pushed += await pushSignalFreezes(managed.signalFrozen);

  const result: SignalTickResult = {
    fired,
    pushed,
    paperOpened: 0,
    paperClosed: managed.signalFrozen.length,
    fixedUpserted: managed.fixedUpserted,
    floatingSignals: managed.floating?.signals.length ?? 0,
    floatingPositions: 0,
    mark: managed.mark,
    intervals: series.map((s) => s.interval),
  };

  // Durable heartbeat so desk/phone can see closed-PC updates are alive.
  await persistWatchHeartbeat(result);

  return result;
}

export function startSignalWatcher() {
  const s = state();
  if (s.started) return;
  s.started = true;

  // First tick shortly after boot (avoid competing with analysis cold start)
  setTimeout(() => {
    void tickSignalWatch().catch(() => {});
  }, 8_000);

  s.timer = setInterval(() => {
    void tickSignalWatch().catch(() => {});
  }, SIGNAL_WATCH_MS);

  // Denser MTM so シグナル仮損益 keeps moving while the desk is closed.
  setTimeout(() => {
    void tickFloatingPnl().catch(() => {});
  }, 12_000);
  s.mtmTimer = setInterval(() => {
    void tickFloatingPnl().catch(() => {});
  }, FLOATING_PNL_WATCH_MS);
}
