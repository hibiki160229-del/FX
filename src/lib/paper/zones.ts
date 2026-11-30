import type { EntrySide } from "@/lib/alerts";
import type { TradeSide } from "@/lib/types";

export type ZoneSide = EntrySide | TradeSide;

function direction(side: ZoneSide): 1 | -1 {
  return side === "long" || side === "buy" ? 1 : -1;
}

export type LevelZone = "none" | "tp" | "sl";

/**
 * 利確圏 / 損切圏 — mark has reached or passed the stored TP / SL level
 * (same threshold as paper auto-exit). TP wins when both would fire.
 */
export function levelZone(
  side: ZoneSide,
  mark: number,
  takeProfit?: number | null,
  stopLoss?: number | null,
): LevelZone {
  const long = direction(side) === 1;
  if (
    takeProfit != null &&
    Number.isFinite(takeProfit) &&
    (long ? mark >= takeProfit : mark <= takeProfit)
  ) {
    return "tp";
  }
  if (
    stopLoss != null &&
    Number.isFinite(stopLoss) &&
    (long ? mark <= stopLoss : mark >= stopLoss)
  ) {
    return "sl";
  }
  return "none";
}

export type FrozenMark = {
  /** Mark used for PnL (TP/SL price when in band, else live mark). */
  mark: number;
  zone: LevelZone;
  /** True when PnL is locked at the TP/SL level (no further MTM drift). */
  frozen: boolean;
};

/**
 * When live mark is inside 利確圏 or 損切圏, pin valuation to that level
 * so 仮損益 / 含み損益 stop drifting past the band hit.
 */
export function effectiveMarkForPnl(
  side: ZoneSide,
  liveMark: number,
  takeProfit?: number | null,
  stopLoss?: number | null,
): FrozenMark {
  const zone = levelZone(side, liveMark, takeProfit, stopLoss);
  if (zone === "tp" && takeProfit != null && Number.isFinite(takeProfit)) {
    return { mark: takeProfit, zone, frozen: true };
  }
  if (zone === "sl" && stopLoss != null && Number.isFinite(stopLoss)) {
    return { mark: stopLoss, zone, frozen: true };
  }
  return { mark: liveMark, zone: "none", frozen: false };
}
