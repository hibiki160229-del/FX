import type { EntrySide } from "@/lib/alerts";
import { LOT_JPY_NOTIONAL } from "./broker";
import type { TradeSide } from "@/lib/types";
import {
  effectiveMarkForPnl,
  isUsableMark,
  levelZone,
  type FrozenMark,
  type LevelZone,
} from "./zones";

export type PnlSide = EntrySide | TradeSide;

export { effectiveMarkForPnl, isUsableMark, levelZone };
export type { FrozenMark, LevelZone };

function direction(side: PnlSide): 1 | -1 {
  return side === "long" || side === "buy" ? 1 : -1;
}

/** Price move → JPY PnL (1 lot = LOT_JPY_NOTIONAL; currently ¥30,000). */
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
  const raw =
    (mark - entryPrice) * direction(side) * (lots * LOT_JPY_NOTIONAL);
  // Integer yen so 利益/損失/合計 counts + sums never drift from display rounding.
  const pnl = Math.round(raw);
  // Avoid signed-zero (−0) so UI never shows 「-￥0」.
  return pnl === 0 ? 0 : pnl;
}

/** Signed price distance from entry to mark (positive = favorable). */
export function favorableMove(side: PnlSide, entryPrice: number, mark: number): number {
  return (mark - entryPrice) * direction(side);
}

export type ZonePnl = {
  pnl: number;
  move: number;
  zone: LevelZone;
  frozen: boolean;
  /** Price used for the PnL (TP/SL when frozen). */
  valuedAt: number;
};

/** PnL at live mark, or frozen at TP/SL when inside that band. */
export function zoneAwarePnl(
  side: PnlSide,
  entryPrice: number,
  liveMark: number,
  lots = 1,
  takeProfit?: number | null,
  stopLoss?: number | null,
): ZonePnl {
  const eff = effectiveMarkForPnl(side, liveMark, takeProfit, stopLoss);
  return {
    pnl: pricePnlJpy(side, entryPrice, eff.mark, lots),
    move: favorableMove(side, entryPrice, eff.mark),
    zone: eff.zone,
    frozen: eff.frozen,
    valuedAt: eff.mark,
  };
}
