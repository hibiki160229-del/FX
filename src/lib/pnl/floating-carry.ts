import { zoneAwarePnl } from "@/lib/paper/pnl";
import type { BarHit } from "./bar-settle";
import type { FloatingSignalRow } from "@/lib/push/floating-pnl-store";
import type { FixedPnlSnapshot } from "@/lib/push/fixed-pnl-store";

/** Soft cap aligned with server_notices MAX — UI still slices to 12. */
export const FLOATING_SIGNAL_SOFT_CAP = 40;

export type CarryFloatingResult = {
  signals: FloatingSignalRow[];
  /** Prior open rows that hit TP/SL this tick (not already in fixed). */
  newlyFrozen: FixedPnlSnapshot[];
};

/**
 * Keep open シグナル仮損益 rows that fell out of the notice feed
 * (server_notices MAX / wipe) until they actually freeze at TP/SL.
 *
 * `fromNotices` is the fresh open set; `prev` is the durable snapshot.
 * Rows already in `fixedKeys` stay dropped. Prior-only rows are revalued
 * at `mark` — frozen → fixed snapshot, else carried forward.
 */
export function carryForwardFloatingSignals(opts: {
  mark: number;
  lots: number;
  fromNotices: FloatingSignalRow[];
  prev: FloatingSignalRow[] | null | undefined;
  fixedKeys: ReadonlySet<string>;
  wipeEpoch?: number;
  cutoffMs?: number;
  now?: number;
  softCap?: number;
  hitFor?: (row: FloatingSignalRow) => BarHit | null;
}): CarryFloatingResult {
  const wipeEpoch = opts.wipeEpoch ?? 0;
  const cutoffMs = opts.cutoffMs ?? 0;
  const now = opts.now ?? Date.now();
  const softCap = opts.softCap ?? FLOATING_SIGNAL_SOFT_CAP;

  const byKey = new Map<string, FloatingSignalRow>();
  for (const row of opts.fromNotices) {
    byKey.set(row.key, row);
  }

  const newlyFrozen: FixedPnlSnapshot[] = [];
  const prevRows = opts.prev ?? [];

  for (const prev of prevRows) {
    if (byKey.has(prev.key)) continue;
    if (opts.fixedKeys.has(prev.key)) continue;
    if (prev.when < wipeEpoch) continue;
    if (cutoffMs > 0 && prev.when < cutoffMs) continue;

    const hit = opts.hitFor?.(prev) ?? null;
    const z = zoneAwarePnl(
      prev.side,
      prev.entryPrice,
      hit ? hit.price : opts.mark,
      opts.lots,
      prev.takeProfit,
      prev.stopLoss,
    );
    if (z.frozen && (z.zone === "tp" || z.zone === "sl")) {
      newlyFrozen.push({
        key: prev.key,
        title: prev.title,
        when: prev.when,
        zone: z.zone,
        pnl: z.pnl === 0 ? 0 : z.pnl,
        kind: "signal",
        side: prev.side,
        valuedAt: z.valuedAt,
        updatedAt: hit ? hit.at : now,
        entryPrice: prev.entryPrice,
      });
      continue;
    }

    byKey.set(prev.key, {
      ...prev,
      pnl: z.pnl === 0 ? 0 : z.pnl,
      move: z.move,
      valuedAt: z.valuedAt,
    });
  }

  const signals = [...byKey.values()]
    .sort((a, b) => b.when - a.when)
    .slice(0, softCap);

  return { signals, newlyFrozen };
}
