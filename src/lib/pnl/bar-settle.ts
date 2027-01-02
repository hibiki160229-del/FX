import { levelZone, type ZoneSide } from "@/lib/paper/zones";
import type { OhlcvBar } from "@/lib/types";

export type SettleBar = OhlcvBar & { spanMs: number };
export type BarHit = { zone: "tp" | "sl"; price: number; at: number };

/**
 * First TP/SL touch in the bars since `since`. Bars that began before the
 * entry are skipped because their range may predate it. When one bar touches
 * both levels, the stop loss is taken.
 */
export function firstBarHit(opts: {
  side: ZoneSide;
  takeProfit: number | null | undefined;
  stopLoss: number | null | undefined;
  enteredAt: number;
  since: number;
  bars: readonly SettleBar[];
  now: number;
}): BarHit | null {
  const long = opts.side === "long" || opts.side === "buy";
  // Degenerate levels keep the existing live-mark behavior.
  const { takeProfit: tp, stopLoss: sl } = opts;
  if (tp == null || sl == null || !(long ? tp > sl : tp < sl)) return null;
  for (const bar of opts.bars) {
    const start = bar.time * 1000;
    if (start < opts.enteredAt || start > opts.now) continue;
    if (start + bar.spanMs <= opts.since) continue;
    if (!(bar.high > 0 && bar.low > 0 && bar.high >= bar.low)) continue;
    const at = Math.min(start, opts.now);
    const adverse = long ? bar.low : bar.high;
    const favorable = long ? bar.high : bar.low;
    if (levelZone(opts.side, adverse, null, opts.stopLoss) === "sl") {
      return { zone: "sl", price: opts.stopLoss as number, at };
    }
    if (levelZone(opts.side, favorable, opts.takeProfit, null) === "tp") {
      return { zone: "tp", price: opts.takeProfit as number, at };
    }
  }
  return null;
}
