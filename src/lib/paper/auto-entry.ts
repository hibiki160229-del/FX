import type { EntryAlert } from "@/lib/alerts";
import { exitDemoSignals } from "@/lib/broker/mt5-demo";
import {
  isOnOrAfterNoticeCutoff,
  NOTICE_FEED_FROM_MS,
} from "@/lib/notices/cutoff";
import { zoneAwarePnl } from "@/lib/paper/pnl";
import { openMarket, type OpenMarketOpts } from "@/lib/paper/broker";
import { isUsableMark } from "@/lib/paper/zones";
import { fetchSettleOhlcv } from "@/lib/data/fetch-ohlcv";
import { firstBarHit, type SettleBar } from "@/lib/pnl/bar-settle";
import { carryForwardFloatingSignals } from "@/lib/pnl/floating-carry";
import { DESK_OHLCV_INTERVAL, DESK_OHLCV_RANGE } from "@/lib/realtime/config";
import {
  getFixedPnlWipeEpoch,
  listFixedPnlSnapshots,
  upsertFixedPnlSnapshots,
  type FixedPnlSnapshot,
} from "@/lib/push/fixed-pnl-store";
import {
  loadFloatingPnlState,
  saveFloatingPnlState,
  type FloatingPnlState,
  type FloatingSignalRow,
} from "@/lib/push/floating-pnl-store";
import {
  listServerNotices,
  type ServerSignalNotice,
} from "@/lib/push/server-notices";
import { resolveLiveQuote } from "@/lib/providers";
import type { PaperState, Position } from "@/lib/types";
import { loadServerPaper, saveServerPaper } from "./server-store";

/** Same default lot size as legacy TradingDesk signal fills. */
export const AUTO_SIGNAL_LOTS = 1;

export type AutoEnterResult = {
  opened: boolean;
  skippedReason?: "duplicate" | "bad_price" | "rejected";
  paper: PaperState;
  position?: Position;
};

export type SignalFrozenFill = {
  noticeId: string;
  reason: "tp" | "sl";
  pnl: number;
  title: string;
};

export type ManagePaperResult = {
  paper: PaperState;
  /** @deprecated Paper auto-close removed; always empty. */
  closed: { id: string; reason: "tp" | "sl"; pnl: number }[];
  /** Newly frozen notice-side TP/SL rows (for push). */
  signalFrozen: SignalFrozenFill[];
  fixedUpserted: number;
  floating: FloatingPnlState | null;
  mark: number | null;
  /** True when settlement waited for missing bar history after a gap. */
  settleDeferred?: boolean;
};

/** Without bars, the live mark may settle only if the last check is this recent. */
export const SETTLE_MAX_BLIND_GAP_MS = 3 * 60_000;

function hasSourceAlert(paper: PaperState, alertId: string): boolean {
  return paper.positions.some((p) => p.sourceAlertId === alertId);
}

function optsFromAlert(
  alert: EntryAlert | ServerSignalNotice,
  openedAt?: number,
): OpenMarketOpts {
  return {
    takeProfit: alert.takeProfit,
    stopLoss: alert.stopLoss,
    note: `自動・シグナル・${alert.title}`,
    sourceAlertId: alert.id,
    openedAt,
  };
}

/**
 * Open one virtual ticket for a server notice / entry alert (idempotent).
 * Kept for API compatibility — callers should not use this after the paper
 * trading UI was removed (notice-side fixed/floating PnL is enough).
 */
export async function autoEnterFromAlert(
  alert: EntryAlert | ServerSignalNotice,
  opts?: { price?: number; openedAt?: number },
): Promise<AutoEnterResult> {
  const paper = await loadServerPaper();
  if (hasSourceAlert(paper, alert.id)) {
    return { opened: false, skippedReason: "duplicate", paper };
  }

  const price =
    opts?.price != null && isUsableMark(opts.price)
      ? opts.price
      : alert.entryPrice;
  if (!isUsableMark(price)) {
    return { opened: false, skippedReason: "bad_price", paper };
  }

  const side = alert.side === "long" ? "buy" : "sell";
  const next = openMarket(
    paper,
    side,
    AUTO_SIGNAL_LOTS,
    price,
    optsFromAlert(alert, opts?.openedAt ?? ("receivedAt" in alert ? alert.receivedAt : undefined)),
  );
  if (next === paper) {
    return { opened: false, skippedReason: "rejected", paper };
  }

  const saved = await saveServerPaper(next);
  const position = saved.positions.find((p) => p.sourceAlertId === alert.id);
  return { opened: true, paper: saved, position };
}

function fixedFromNotice(
  n: ServerSignalNotice,
  zone: "tp" | "sl",
  pnl: number,
  valuedAt: number,
  settledAt = Date.now(),
): FixedPnlSnapshot {
  return {
    key: `sig:${n.id}`,
    title: n.title,
    when: n.receivedAt,
    zone,
    pnl: pnl === 0 ? 0 : pnl,
    kind: "signal",
    side: n.side,
    valuedAt,
    updatedAt: settledAt,
    entryPrice: n.entryPrice,
  };
}

function floatingFromNotice(
  n: ServerSignalNotice,
  pnl: number,
  move: number,
  valuedAt: number,
): FloatingSignalRow {
  return {
    key: `sig:${n.id}`,
    noticeId: n.id,
    side: n.side,
    labelJa: n.labelJa,
    title: n.title,
    when: n.receivedAt,
    entryPrice: n.entryPrice,
    takeProfit: n.takeProfit,
    stopLoss: n.stopLoss,
    pnl: pnl === 0 ? 0 : pnl,
    move,
    valuedAt,
  };
}

/**
 * Notice-side TP/SL freeze + open シグナル仮損益 snapshot.
 * Does not open/close the durable paper book (avoids orphan account and
 * シグナル/建玉 double-count in 固定仮損益).
 */
export async function manageOpenPaper(
  mark: number,
  barSource?: string,
): Promise<ManagePaperResult> {
  const paper = await loadServerPaper();
  if (!isUsableMark(mark)) {
    return {
      paper,
      closed: [],
      signalFrozen: [],
      fixedUpserted: 0,
      floating: null,
      mark: null,
    };
  }

  const snapshots: FixedPnlSnapshot[] = [];
  const floatingSignals: FloatingSignalRow[] = [];
  const wipeEpoch = await getFixedPnlWipeEpoch();
  const [notices, existing, prevFloating] = await Promise.all([
    listServerNotices(),
    listFixedPnlSnapshots(),
    loadFloatingPnlState(),
  ]);
  const existingKeys = new Set(existing.map((r) => r.key));

  const now = Date.now();
  const since = prevFloating?.barsCheckedAt ?? prevFloating?.updatedAt ?? now;
  const bars = barSource ? await loadSettleBars(since, now, barSource) : null;
  if (barSource && !bars && now - since > SETTLE_MAX_BLIND_GAP_MS) {
    // Fixed rows are permanent, so wait for history instead of guessing.
    return {
      paper,
      closed: [],
      signalFrozen: [],
      fixedUpserted: 0,
      floating: prevFloating,
      mark,
      settleDeferred: true,
    };
  }
  // Without bars, keep the cursor so the next check covers this span.
  const barsCheckedAt = bars ? now : barSource ? since : prevFloating?.barsCheckedAt;
  const hitFor = (row: {
    side: "long" | "short";
    takeProfit: number;
    stopLoss: number;
    enteredAt: number;
  }) => (bars ? firstBarHit({ ...row, since, bars, now }) : null);

  for (const n of notices) {
    if (!isOnOrAfterNoticeCutoff(n.receivedAt)) continue;
    // Pre-wipe notices must not float then vanish on TP/SL — same gate as 固定仮損益.
    if (n.receivedAt < wipeEpoch) continue;
    const key = `sig:${n.id}`;
    // Sticky freeze: once in 固定仮損益, never re-open as シグナル仮損益 when
    // mark pulls back out of the TP/SL band (that resurrect made the panel
    // flicker 出てくる/消える on every MTM tick around the level).
    if (existingKeys.has(key)) continue;
    const hit = hitFor({ ...n, enteredAt: n.receivedAt });
    const z = zoneAwarePnl(
      n.side,
      n.entryPrice,
      hit ? hit.price : mark,
      AUTO_SIGNAL_LOTS,
      n.takeProfit,
      n.stopLoss,
    );
    if (z.frozen && (z.zone === "tp" || z.zone === "sl")) {
      snapshots.push(fixedFromNotice(n, z.zone, z.pnl, z.valuedAt, hit?.at));
      continue;
    }
    floatingSignals.push(floatingFromNotice(n, z.pnl, z.move, z.valuedAt));
  }

  // Notice feed is capped (MAX 40). Open rows that aged out of that table
  // must stay in floating until TP/SL — otherwise シグナル仮損益 shrinks.
  // Include this-tick notice freezes so carry does not double-emit them.
  const dropKeys = new Set(existingKeys);
  for (const s of snapshots) dropKeys.add(s.key);
  const carried = carryForwardFloatingSignals({
    mark,
    lots: AUTO_SIGNAL_LOTS,
    fromNotices: floatingSignals,
    prev: prevFloating?.signals,
    fixedKeys: dropKeys,
    wipeEpoch,
    cutoffMs: NOTICE_FEED_FROM_MS,
    hitFor: (row) => hitFor({ ...row, enteredAt: row.when }),
  });
  snapshots.push(...carried.newlyFrozen);

  const signalFrozen: SignalFrozenFill[] = snapshots
    .filter((s) => !existingKeys.has(s.key))
    .map((s) => ({
      noticeId: s.key.replace(/^sig:/, ""),
      reason: s.zone,
      pnl: s.pnl,
      title: s.title,
    }));

  let fixedUpserted = 0;
  if (snapshots.length > 0) {
    const result = await upsertFixedPnlSnapshots(snapshots);
    fixedUpserted = result.upserted;
    await exitDemoSignals(signalFrozen).catch(() => {});
  }

  const floating = await saveFloatingPnlState({
    mark,
    updatedAt: Date.now(),
    barsCheckedAt,
    signals: carried.signals,
    positions: [],
  });

  return {
    paper,
    closed: [],
    signalFrozen,
    fixedUpserted,
    floating,
    mark,
  };
}

/** Resolve a live mid and refresh notice-side floating/fixed PnL. */
export async function tickPaperManagement(): Promise<ManagePaperResult> {
  const quote = await resolveLiveQuote();
  const mark = quote && isUsableMark(quote.mid) ? quote.mid : null;
  if (mark == null) {
    const paper = await loadServerPaper();
    return {
      paper,
      closed: [],
      signalFrozen: [],
      fixedUpserted: 0,
      floating: null,
      mark: null,
    };
  }
  return manageOpenPaper(mark, quote!.source);
}

/**
 * 1m bars since the last check, from the same provider as the live mark.
 * Gaps older than the 1m history are filled with 15m bars.
 */
async function loadSettleBars(
  since: number,
  now: number,
  source: string,
): Promise<SettleBar[] | null> {
  try {
    const fine = await fetchSettleOhlcv(DESK_OHLCV_RANGE, DESK_OHLCV_INTERVAL, source);
    if (!fine || fine.source !== source || fine.bars.length === 0) return null;
    const first = fine.bars[0].time * 1000;
    const out: SettleBar[] = [];
    if (since < first && now - since > 4 * 86_400_000) {
      const coarse = await fetchSettleOhlcv("60d", "15m", source);
      if (!coarse || coarse.source !== source) return null;
      for (const b of coarse.bars) {
        if (b.time * 1000 + 900_000 <= first) out.push({ ...b, spanMs: 900_000 });
      }
    }
    for (const b of fine.bars) {
      if (b.time * 1000 + 60_000 > since) out.push({ ...b, spanMs: 60_000 });
    }
    return out;
  } catch {
    return null;
  }
}
