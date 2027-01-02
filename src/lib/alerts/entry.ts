import type { RuleId } from "@/lib/signals";
import type { OhlcvBar, SignalHint } from "@/lib/types";
import { computeRiskLevels } from "./levels";
import {
  btSnapshotForAlert,
  preferEntryAlert,
  stickyRankFromHintOrder,
  type RuleBtSnapshot,
} from "./opposite";
import {
  MIN_ENTRY_STRENGTH,
  type EntryAlert,
  type EntrySide,
} from "./types";

function bodySize(b: OhlcvBar) {
  return Math.abs(b.close - b.open);
}

function rangeSize(b: OhlcvBar) {
  return Math.max(1e-9, b.high - b.low);
}

function lowerWick(b: OhlcvBar) {
  return Math.min(b.open, b.close) - b.low;
}

function upperWick(b: OhlcvBar) {
  return b.high - Math.max(b.open, b.close);
}

/**
 * Price-action confirmation gate.
 * We only emit entry alerts when the latest candle shows a chart shape that
 * matches the intended direction (breakout / engulfing / rejection wick).
 */
function chartConfirmsAtTip(
  side: EntrySide,
  bars: OhlcvBar[],
): boolean {
  if (bars.length < 3) return false;
  const c0 = bars[bars.length - 1];
  const c1 = bars[bars.length - 2];
  const c2 = bars[bars.length - 3];

  const bullishClose = c0.close > c0.open;
  const bearishClose = c0.close < c0.open;
  const breakoutUp = c0.close > c1.high;
  const breakoutDown = c0.close < c1.low;

  const bullishEngulf =
    c1.close < c1.open &&
    c0.close > c0.open &&
    c0.open <= c1.close &&
    c0.close >= c1.open;
  const bearishEngulf =
    c1.close > c1.open &&
    c0.close < c0.open &&
    c0.open >= c1.close &&
    c0.close <= c1.open;

  const rejLong =
    lowerWick(c0) / rangeSize(c0) >= 0.45 &&
    bodySize(c0) / rangeSize(c0) >= 0.2 &&
    c0.close >= c1.close;
  const rejShort =
    upperWick(c0) / rangeSize(c0) >= 0.45 &&
    bodySize(c0) / rangeSize(c0) >= 0.2 &&
    c0.close <= c1.close;

  const microTrendUp = c1.close > c2.close;
  const microTrendDown = c1.close < c2.close;

  if (side === "long") {
    return (
      (breakoutUp && bullishClose) ||
      bullishEngulf ||
      (rejLong && microTrendUp)
    );
  }
  return (
    (breakoutDown && bearishClose) ||
    bearishEngulf ||
    (rejShort && microTrendDown)
  );
}

/**
 * Confirm on the tip bar. Optionally also accept the last *closed* bar when the
 * forming tip fails — closed-app densify cannot accumulate SSE range the way
 * the open desk does, so tip-only confirms starve server fires.
 */
function chartConfirms(
  side: EntrySide,
  bars: OhlcvBar[],
  allowClosedBarConfirm: boolean,
): boolean {
  if (chartConfirmsAtTip(side, bars)) return true;
  if (!allowClosedBarConfirm || bars.length < 4) return false;
  return chartConfirmsAtTip(side, bars.slice(0, -1));
}

/** False when rounding collapsed TP or SL onto the entry (flat prices). */
export function hasDistinctLevels(a: {
  side: EntrySide;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
}): boolean {
  return a.side === "long"
    ? a.stopLoss < a.entryPrice && a.entryPrice < a.takeProfit
    : a.takeProfit < a.entryPrice && a.entryPrice < a.stopLoss;
}

function fingerprint(
  side: EntrySide,
  at: number,
  signalIds: string[],
): string {
  return `${side}:${at}:${[...signalIds].sort().join("+")}`;
}

function aggregateSide(
  hints: SignalHint[],
  side: EntrySide,
  entryPrice: number,
  bars: OhlcvBar[],
  allowClosedBarConfirm: boolean,
): EntryAlert | null {
  const matched = hints.filter((h) => h.side === side);
  if (matched.length === 0) return null;
  if (!chartConfirms(side, bars, allowClosedBarConfirm)) return null;

  const strength =
    matched.reduce((s, h) => s + h.strength, 0) / matched.length;
  if (strength < MIN_ENTRY_STRENGTH) return null;

  const signalIds = matched.map((h) => h.id);
  const at = matched.reduce((m, h) => Math.max(m, h.at), 0);
  const levels = computeRiskLevels(entryPrice, side, bars);
  const rounded = Math.round(entryPrice * 1000) / 1000;
  if (!hasDistinctLevels({ side, entryPrice: rounded, ...levels })) return null;
  const labelJa = side === "long" ? ("買い" as const) : ("売り" as const);
  const primary = matched[0];

  return {
    id: fingerprint(side, at, signalIds),
    side,
    labelJa,
    title:
      matched.length === 1
        ? `${labelJa}エントリー — ${primary.title}`
        : `${labelJa}エントリー — ${matched.length}件のシグナル合流`,
    reasons: matched.map((h) => `${h.title}：${h.reason}`),
    signalIds,
    strength,
    entryPrice: Math.round(entryPrice * 1000) / 1000,
    takeProfit: levels.takeProfit,
    stopLoss: levels.stopLoss,
    risk: levels.risk,
    rewardR: levels.rewardR,
    atr: levels.atr,
    method: levels.method,
    at,
  };
}

export type BuildEntryAlertsOpts = {
  /**
   * When true, chartConfirms may use the last closed bar if the forming tip
   * fails. Use on closed-app / keepalive paths only — open desk keeps tip-only
   * confirms with SSE-painted range.
   */
  allowClosedBarConfirm?: boolean;
  /**
   * BT metrics for firing rules — when both sides confirm, keep the higher
   * WR (then return, then score).
   */
  ruleBtLookup?: ReadonlyMap<RuleId, RuleBtSnapshot>;
};

/**
 * Build clear buy/sell entry alerts from active signal hints + mark price.
 * Never emits both sides at once — same-time buy+sell leaves one side losing.
 * Keep at most one: higher BT WR → return → score; else strength / sticky.
 */
export function buildEntryAlerts(
  hints: SignalHint[],
  bars: OhlcvBar[],
  entryPrice?: number,
  opts?: BuildEntryAlertsOpts,
): EntryAlert[] {
  if (hints.length === 0 || bars.length === 0) return [];
  const mark = entryPrice ?? bars[bars.length - 1]?.close;
  if (!mark || !Number.isFinite(mark) || mark <= 0) return [];
  const allowClosedBarConfirm = opts?.allowClosedBarConfirm === true;

  const long = aggregateSide(hints, "long", mark, bars, allowClosedBarConfirm);
  const short = aggregateSide(
    hints,
    "short",
    mark,
    bars,
    allowClosedBarConfirm,
  );

  if (!long && !short) return [];
  if (long && !short) return [long];
  if (short && !long) return [short];

  const lookup = opts?.ruleBtLookup;
  const stickyRank = stickyRankFromHintOrder(hints.map((h) => h.id));
  return [
    preferEntryAlert(long!, short!, {
      stickyRank,
      btForAlert: lookup
        ? (alert) => btSnapshotForAlert(alert, lookup)
        : undefined,
    }),
  ];
}

/** Levels for an open paper position at its own entry (TP/SL hints). */
export function levelsForPosition(
  side: "buy" | "sell",
  positionEntry: number,
  bars: OhlcvBar[],
) {
  return computeRiskLevels(positionEntry, side, bars);
}
