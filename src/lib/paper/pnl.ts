import type { EntrySide } from "@/lib/alerts";
import { LOT_JPY_NOTIONAL } from "./broker";
import type { TradeSide } from "@/lib/types";

export type PnlSide = EntrySide | TradeSide;

function direction(side: PnlSide): 1 | -1 {
  return side === "long" || side === "buy" ? 1 : -1;
}

/** Price move → JPY paper PnL (same notional as the paper broker). */
export function pricePnlJpy(
  side: PnlSide,
  entryPrice: number,
  mark: number,
  lots = 1,
): number {
  if (
    !Number.isFinite(entryPrice) ||
    !Number.isFinite(mark) ||
    !Number.isFinite(lots) ||
    lots <= 0
  ) {
    return 0;
  }
  return (mark - entryPrice) * direction(side) * (lots * LOT_JPY_NOTIONAL);
}

/** Signed price distance from entry to mark (positive = favorable). */
export function favorableMove(side: PnlSide, entryPrice: number, mark: number): number {
  return (mark - entryPrice) * direction(side);
}

export type LevelZone = "none" | "tp" | "sl";

export function levelZone(
  side: PnlSide,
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
