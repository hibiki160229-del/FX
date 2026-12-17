/**
 * Pass79: Learn 17 NEW web TA sources (exclude prior 6 guides).
 * Floors: n≥50, WR≥55%, ret>0, MDD≤25%. Prefer shorter TFs + TF-scoped HOLD.
 * Pair: USD/JPY. Yahoo ranges per prefs.
 */
import { mkdirSync, writeFileSync } from "fs";
import { fetchUsdJpyOhlcv } from "../src/lib/data/fetch-ohlcv";
import { backtestRule } from "../src/lib/analysis/backtest";
import { checkFloors, compositeScore } from "../src/lib/analysis/score";
import {
  DEFAULT_SCORE_FLOORS,
  PREFERRED_MIN_TRADES,
} from "../src/lib/analysis/types";
import type { RuleId, RuleParams } from "../src/lib/signals/definitions";
import {
  DEFAULT_RULE_SET,
  RULE_SETS_BY_INTERVAL,
} from "../src/lib/signals/definitions";
import type { OhlcvBar } from "../src/lib/types";

type Cand = {
  note: string;
  source: string;
  ruleId: RuleId;
  params: RuleParams[RuleId];
};

/** Encodeable candidates distilled from full reads of the 17 sites. */
const CANDIDATES: Cand[] = [
  // 1 matsutaka — MA20/50/200, RSI70/30, BB±2, DT/DB, triangle→consol
  {
    note: "MA20/50 GC",
    source: "web:matsutaka",
    ruleId: "ma_cross",
    params: { fast: 20, slow: 50 },
  },
  {
    note: "MA50/200 GC",
    source: "web:matsutaka",
    ruleId: "ma_cross",
    params: { fast: 50, slow: 200 },
  },
  {
    note: "RSI14 30/70",
    source: "web:matsutaka",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 30, overbought: 70 },
  },
  {
    note: "BB20×2",
    source: "web:matsutaka",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2 },
  },
  {
    note: "DB look48",
    source: "web:matsutaka",
    ruleId: "double_bottom_break",
    params: {
      lookback: 48,
      minSeparation: 6,
      maxSeparation: 36,
      troughTolerancePct: 0.0018,
      necklineBufferAtr: 0.08,
      atrPeriod: 14,
    },
  },
  {
    note: "DT look48",
    source: "web:matsutaka",
    ruleId: "double_top_break",
    params: {
      lookback: 48,
      minSeparation: 6,
      maxSeparation: 36,
      peakTolerancePct: 0.0018,
      necklineBufferAtr: 0.08,
      atrPeriod: 14,
    },
  },
  {
    note: "Triangle consol8/1.2",
    source: "web:matsutaka",
    ruleId: "consol_break",
    params: { window: 8, maxRangeAtr: 1.2, atrPeriod: 14 },
  },

  // 2 straderz — SMA stack PO, HH/HL≈swing, accum→consol
  {
    note: "PO SMA20/50",
    source: "web:straderz",
    ruleId: "ma_cross",
    params: { fast: 20, slow: 50 },
  },
  {
    note: "PO EMA20/50",
    source: "web:straderz",
    ruleId: "ema_cross",
    params: { fast: 20, slow: 50 },
  },
  {
    note: "Swing LB20+SMA200",
    source: "web:straderz",
    ruleId: "swing_break",
    params: { lookback: 20, trendPeriod: 200, trendKind: "sma" },
  },
  {
    note: "Accum consol10/1.5",
    source: "web:straderz",
    ruleId: "consol_break",
    params: { window: 10, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "FB LB20 retest",
    source: "web:straderz",
    ruleId: "false_break",
    params: { lookback: 20 },
  },

  // 3 zerokaratoshi — RSI14 70/30 (+80/20, JP RSI9), MACD12/26/9, BB20×2
  {
    note: "RSI14 20/80",
    source: "web:zerokara",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 20, overbought: 80 },
  },
  {
    note: "RSI9 30/70 JP",
    source: "web:zerokara",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 30, overbought: 70 },
  },
  {
    note: "MACD12/26/9 hist",
    source: "web:zerokara",
    ruleId: "macd_hist_flip",
    params: { fast: 12, slow: 26, signal: 9 },
  },
  {
    note: "BB20×2 mean-rev",
    source: "web:zerokara",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2 },
  },
  {
    note: "BB20×2.5 stretch",
    source: "web:zerokara",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2.5 },
  },
  {
    note: "Squeeze20×2 lb12",
    source: "web:zerokara",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 12 },
  },

  // 4 freecharting — MA20/50/200, EMA12/26, BB20×2, DC20, Ichimoku≈9/26
  {
    note: "EMA12/26",
    source: "web:freecharting",
    ruleId: "ema_cross",
    params: { fast: 12, slow: 26 },
  },
  {
    note: "MA20/200",
    source: "web:freecharting",
    ruleId: "ma_cross",
    params: { fast: 20, slow: 200 },
  },
  {
    note: "Ichimoku TK/KJ≈MA9/26",
    source: "web:freecharting",
    ruleId: "ma_cross",
    params: { fast: 9, slow: 26 },
  },
  {
    note: "Donchian≈swing20",
    source: "web:freecharting",
    ruleId: "swing_break",
    params: { lookback: 20 },
  },
  {
    note: "Donchian≈swing55",
    source: "web:freecharting",
    ruleId: "swing_break",
    params: { lookback: 55 },
  },
  {
    note: "BB20×1.5",
    source: "web:freecharting",
    ruleId: "bb_touch",
    params: { period: 20, mult: 1.5 },
  },
  {
    note: "Squeeze20×2 lb20",
    source: "web:freecharting",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 20 },
  },

  // 5 okasan ichimoku — tenkan9/kijun26, cloud≈52 swing filter
  {
    note: "TK/KJ 9/26",
    source: "web:okasan-ichimoku",
    ruleId: "ma_cross",
    params: { fast: 9, slow: 26 },
  },
  {
    note: "EMA9/26 ichi-proxy",
    source: "web:okasan-ichimoku",
    ruleId: "ema_cross",
    params: { fast: 9, slow: 26 },
  },
  {
    note: "Cloud break≈swing26+SMA52",
    source: "web:okasan-ichimoku",
    ruleId: "swing_break",
    params: { lookback: 26, trendPeriod: 52, trendKind: "sma" },
  },
  {
    note: "Ichi bounce SMA26",
    source: "web:okasan-ichimoku",
    ruleId: "ma_bounce",
    params: { period: 26, kind: "sma", trendPeriod: 52 },
  },

  // 6 kawasakidoruemon — popular SMA5/25/75/200, MACD, BB, RSI
  {
    note: "SMA5/25 JP",
    source: "web:kawasaki",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 25 },
  },
  {
    note: "SMA25/75 JP",
    source: "web:kawasaki",
    ruleId: "ma_cross",
    params: { fast: 25, slow: 75 },
  },
  {
    note: "EMA12/26 MACD-proxy",
    source: "web:kawasaki",
    ruleId: "ema_cross",
    params: { fast: 12, slow: 26 },
  },
  {
    note: "RSI14 30/70 rank",
    source: "web:kawasaki",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 30, overbought: 70 },
  },
  {
    note: "BB20×2 rank",
    source: "web:kawasaki",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2 },
  },
  {
    note: "MACD hist flip",
    source: "web:kawasaki",
    ruleId: "macd_hist_flip",
    params: { fast: 12, slow: 26, signal: 9 },
  },

  // 7 oanda panrolling — Dow/DB/flag/ADX→consol+swing, pivot≈swing1d
  {
    note: "DB mid48",
    source: "web:oanda-panrolling",
    ruleId: "double_bottom_break",
    params: {
      lookback: 36,
      minSeparation: 4,
      maxSeparation: 28,
      troughTolerancePct: 0.002,
      necklineBufferAtr: 0.1,
      atrPeriod: 14,
    },
  },
  {
    note: "DT mid36",
    source: "web:oanda-panrolling",
    ruleId: "double_top_break",
    params: {
      lookback: 36,
      minSeparation: 4,
      maxSeparation: 28,
      peakTolerancePct: 0.002,
      necklineBufferAtr: 0.1,
      atrPeriod: 14,
    },
  },
  {
    note: "Flag consol6/1.0",
    source: "web:oanda-panrolling",
    ruleId: "consol_break",
    params: { window: 6, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  {
    note: "Swing LB14",
    source: "web:oanda-panrolling",
    ruleId: "swing_break",
    params: { lookback: 14 },
  },
  {
    note: "Inside bar SMA10",
    source: "web:oanda-panrolling",
    ruleId: "inside_bar_break",
    params: { maPeriod: 10, maKind: "sma" },
  },

  // 8 click-sec chart — MA short/long GC, BB±2, RSI70/30, squeeze
  {
    note: "SMA5/15 click",
    source: "web:click-chart",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 15 },
  },
  {
    note: "BB20×2 click",
    source: "web:click-chart",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2 },
  },
  {
    note: "BB20×3 extreme",
    source: "web:click-chart",
    ruleId: "bb_touch",
    params: { period: 20, mult: 3 },
  },
  {
    note: "RSI14 20/80 click",
    source: "web:click-chart",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 20, overbought: 80 },
  },
  {
    note: "Squeeze→BO lb8",
    source: "web:click-chart",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 8 },
  },
  {
    note: "Ichi TK/KJ 9/26",
    source: "web:click-chart",
    ruleId: "ma_cross",
    params: { fast: 9, slow: 26 },
  },

  // 9 click-sec trend — HH/HL, MA slope, DT/DB, H&S≈DB/DT, range BO
  {
    note: "Swing LB10 trend",
    source: "web:click-trend",
    ruleId: "swing_break",
    params: { lookback: 10 },
  },
  {
    note: "Swing LB30 trend",
    source: "web:click-trend",
    ruleId: "swing_break",
    params: { lookback: 30 },
  },
  {
    note: "DB range→BO",
    source: "web:click-trend",
    ruleId: "double_bottom_break",
    params: {
      lookback: 60,
      minSeparation: 8,
      maxSeparation: 40,
      troughTolerancePct: 0.0015,
      necklineBufferAtr: 0.05,
      atrPeriod: 14,
    },
  },
  {
    note: "DT range→BO",
    source: "web:click-trend",
    ruleId: "double_top_break",
    params: {
      lookback: 60,
      minSeparation: 8,
      maxSeparation: 40,
      peakTolerancePct: 0.0015,
      necklineBufferAtr: 0.05,
      atrPeriod: 14,
    },
  },
  {
    note: "Range consol12/1.5",
    source: "web:click-trend",
    ruleId: "consol_break",
    params: { window: 12, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "FB LB12 fake-BO",
    source: "web:click-trend",
    ruleId: "false_break",
    params: { lookback: 12 },
  },

  // 10 zai diamond — triangle/pennant/flag/wedge continuation
  {
    note: "Pennant consol5/1.0",
    source: "web:zai-diamond",
    ruleId: "consol_break",
    params: { window: 5, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  {
    note: "Flag consol7/1.2",
    source: "web:zai-diamond",
    ruleId: "consol_break",
    params: { window: 7, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "Wedge consol9/1.0",
    source: "web:zai-diamond",
    ruleId: "consol_break",
    params: { window: 9, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  {
    note: "Triangle consol15/1.5",
    source: "web:zai-diamond",
    ruleId: "consol_break",
    params: { window: 15, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "Squeeze flag proxy",
    source: "web:zai-diamond",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 10 },
  },

  // 11 zyromarkets — triangles/flags/wedges + FB close confirm
  {
    note: "Asc triangle consol8/1.0",
    source: "web:zyro",
    ruleId: "consol_break",
    params: { window: 8, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  {
    note: "FB LB15 close-confirm",
    source: "web:zyro",
    ruleId: "false_break",
    params: { lookback: 15 },
  },
  {
    note: "FB LB25",
    source: "web:zyro",
    ruleId: "false_break",
    params: { lookback: 25 },
  },
  {
    note: "Swing LB12 breakout",
    source: "web:zyro",
    ruleId: "swing_break",
    params: { lookback: 12 },
  },
  {
    note: "Bull flag inside",
    source: "web:zyro",
    ruleId: "inside_bar_break",
    params: { maPeriod: 20, maKind: "ema" },
  },

  // 12 chart-analysis sakata — three soldiers≈consol/ma, H&S≈DT/DB, sanpo
  {
    note: "Sanpo consol5/1.2",
    source: "web:sakata-chart",
    ruleId: "consol_break",
    params: { window: 5, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "三尊≈DT60",
    source: "web:sakata-chart",
    ruleId: "double_top_break",
    params: {
      lookback: 72,
      minSeparation: 10,
      maxSeparation: 48,
      peakTolerancePct: 0.0025,
      necklineBufferAtr: 0.1,
      atrPeriod: 14,
    },
  },
  {
    note: "逆三尊≈DB60",
    source: "web:sakata-chart",
    ruleId: "double_bottom_break",
    params: {
      lookback: 72,
      minSeparation: 10,
      maxSeparation: 48,
      troughTolerancePct: 0.0025,
      necklineBufferAtr: 0.1,
      atrPeriod: 14,
    },
  },
  {
    note: "赤三兵≈inside+SMA",
    source: "web:sakata-chart",
    ruleId: "inside_bar_break",
    params: { maPeriod: 5, maKind: "sma" },
  },
  {
    note: "Engulf≈FB LB8",
    source: "web:sakata-chart",
    ruleId: "false_break",
    params: { lookback: 8 },
  },

  // 13 sakata-signal — same + raise/lower sanpo
  {
    note: "上げ三法 consol6/1.5",
    source: "web:sakata-signal",
    ruleId: "consol_break",
    params: { window: 6, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "下げ三法 consol6/1.5",
    source: "web:sakata-signal",
    ruleId: "consol_break",
    params: { window: 6, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "抱き線 FB LB6",
    source: "web:sakata-signal",
    ruleId: "false_break",
    params: { lookback: 6 },
  },
  {
    note: "孕み inside plain",
    source: "web:sakata-signal",
    ruleId: "inside_bar_break",
    params: {},
  },
  {
    note: "三空 proxy squeeze",
    source: "web:sakata-signal",
    ruleId: "bb_squeeze_break",
    params: { period: 10, mult: 1.5, lookback: 6 },
  },

  // 14 goforexhub — S/R structure, FB retest, swing HH/HL
  {
    note: "Structure swing LB20",
    source: "web:goforexhub",
    ruleId: "swing_break",
    params: { lookback: 20 },
  },
  {
    note: "Retest FB LB18",
    source: "web:goforexhub",
    ruleId: "false_break",
    params: { lookback: 18 },
  },
  {
    note: "Retest FB LB30",
    source: "web:goforexhub",
    ruleId: "false_break",
    params: { lookback: 30 },
  },
  {
    note: "Zone consol10/1.2",
    source: "web:goforexhub",
    ruleId: "consol_break",
    params: { window: 10, maxRangeAtr: 1.2, atrPeriod: 14 },
  },

  // 15 fxpulses — RSI14 70/30, MACD, EMA20/50, EMA200 filter
  {
    note: "RSI14 30/70 pulses",
    source: "web:fxpulses",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 30, overbought: 70 },
  },
  {
    note: "EMA20/50 pulses",
    source: "web:fxpulses",
    ruleId: "ema_cross",
    params: { fast: 20, slow: 50 },
  },
  {
    note: "MA bounce 50+200",
    source: "web:fxpulses",
    ruleId: "ma_bounce",
    params: { period: 50, kind: "ema", trendPeriod: 200 },
  },
  {
    note: "MA bounce 20 EMA",
    source: "web:fxpulses",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "ema" },
  },
  {
    note: "MACD pulses",
    source: "web:fxpulses",
    ruleId: "macd_hist_flip",
    params: { fast: 12, slow: 26, signal: 9 },
  },
  {
    note: "BB20×2 + trend200",
    source: "web:fxpulses",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2, trendPeriod: 200 },
  },

  // 16 be4tradingforex — structure + RSI/MACD/BB + patterns
  {
    note: "RSI14 35/65",
    source: "web:be4",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 35, overbought: 65 },
  },
  {
    note: "EMA12/26 be4",
    source: "web:be4",
    ruleId: "ema_cross",
    params: { fast: 12, slow: 26 },
  },
  {
    note: "BB20×2.5 be4",
    source: "web:be4",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2.5 },
  },
  {
    note: "Pattern DB40",
    source: "web:be4",
    ruleId: "double_bottom_break",
    params: {
      lookback: 40,
      minSeparation: 5,
      maxSeparation: 30,
      troughTolerancePct: 0.002,
      necklineBufferAtr: 0.08,
      atrPeriod: 14,
    },
  },
  {
    note: "Flag consol7/1.0",
    source: "web:be4",
    ruleId: "consol_break",
    params: { window: 7, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  {
    note: "FB LB40 HTF",
    source: "web:be4",
    ruleId: "false_break",
    params: { lookback: 40 },
  },

  // 17 hiro-fx granville — buy2/3 ma_bounce SMA25, GC≈cross, 20/75/200
  {
    note: "Granville bounce SMA25",
    source: "web:hiro-granville",
    ruleId: "ma_bounce",
    params: { period: 25, kind: "sma" },
  },
  {
    note: "Granville bounce SMA20",
    source: "web:hiro-granville",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "sma" },
  },
  {
    note: "Granville bounce SMA25+75",
    source: "web:hiro-granville",
    ruleId: "ma_bounce",
    params: { period: 25, kind: "sma", trendPeriod: 75 },
  },
  {
    note: "Granville bounce SMA20+200",
    source: "web:hiro-granville",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "sma", trendPeriod: 200 },
  },
  {
    note: "Granville GC SMA5/25",
    source: "web:hiro-granville",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 25 },
  },
  {
    note: "Granville GC SMA25/75",
    source: "web:hiro-granville",
    ruleId: "ma_cross",
    params: { fast: 25, slow: 75 },
  },
  {
    note: "Granville EMA20 bounce",
    source: "web:hiro-granville",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "ema" },
  },
  // Short-TF RSI variants favored by prefs (shorter TF preference)
  {
    note: "RSI7 30/70 short",
    source: "web:matsutaka+zerokara",
    ruleId: "rsi_reversal",
    params: { period: 7, oversold: 30, overbought: 70 },
  },
  {
    note: "RSI9 25/75 short",
    source: "web:zerokara",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 75 },
  },
  {
    note: "BB10×1.5 short",
    source: "web:freecharting",
    ruleId: "bb_touch",
    params: { period: 10, mult: 1.5 },
  },
  {
    note: "BB21×2 short",
    source: "web:kawasaki",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2 },
  },
  {
    note: "FB LB13 short",
    source: "web:goforexhub",
    ruleId: "false_break",
    params: { lookback: 13 },
  },
  {
    note: "FB LB49 mid",
    source: "web:zyro",
    ruleId: "false_break",
    params: { lookback: 49 },
  },
  {
    note: "HOLD consol9/1.5",
    source: "web:zai+sakata",
    ruleId: "consol_break",
    params: { window: 9, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
];

function dedupeCands(cands: Cand[]): Cand[] {
  const seen = new Set<string>();
  const out: Cand[] = [];
  for (const c of cands) {
    const key = `${c.ruleId}:${JSON.stringify(c.params)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

function agg4h(bars: OhlcvBar[]): OhlcvBar[] {
  const out: OhlcvBar[] = [];
  for (let i = 0; i + 3 < bars.length; i += 4) {
    const chunk = bars.slice(i, i + 4);
    out.push({
      time: chunk[0].time,
      open: chunk[0].open,
      high: Math.max(...chunk.map((b) => b.high)),
      low: Math.min(...chunk.map((b) => b.low)),
      close: chunk[chunk.length - 1].close,
      volume: chunk.reduce((s, b) => s + (b.volume ?? 0), 0),
    });
  }
  return out;
}

function alreadyEnabled(tf: string, ruleId: string, params: unknown): boolean {
  const set = RULE_SETS_BY_INTERVAL[tf] ?? DEFAULT_RULE_SET;
  return set.rules.some(
    (r) =>
      r.enabled &&
      r.id === ruleId &&
      JSON.stringify(r.params) === JSON.stringify(params),
  );
}

async function main() {
  const floors = DEFAULT_SCORE_FLOORS;
  const unique = dedupeCands(CANDIDATES);
  const barsByTf: Record<string, OhlcvBar[]> = {};
  const datasets: Record<string, unknown> = {};
  const specs = [
    { key: "1m", range: "7d", interval: "1m" },
    { key: "5m", range: "60d", interval: "5m" },
    { key: "15m", range: "60d", interval: "15m" },
    { key: "30m", range: "60d", interval: "30m" },
    { key: "1h", range: "1y", interval: "1h" },
    { key: "4h", range: "1y", interval: "1h", agg: true as const },
    { key: "1d", range: "1y", interval: "1d" },
  ];

  for (const tf of specs) {
    const ohlcv = await fetchUsdJpyOhlcv(tf.range, tf.interval);
    const bars = "agg" in tf && tf.agg ? agg4h(ohlcv.bars) : ohlcv.bars;
    barsByTf[tf.key] = bars;
    datasets[tf.key] = { bars: bars.length, source: ohlcv.source };
    console.error(`loaded ${tf.key}: ${bars.length} src=${ohlcv.source}`);
  }

  const actives: Array<Record<string, unknown>> = [];
  for (const [tf, set] of Object.entries(RULE_SETS_BY_INTERVAL)) {
    if (tf === "60m" || !barsByTf[tf]) continue;
    for (const r of set.rules.filter((x) => x.enabled)) {
      const m = backtestRule(barsByTf[tf], r.id, r.params as never);
      const { passed, failReasons } = checkFloors(m, floors);
      actives.push({
        tf,
        ruleId: r.id,
        params: r.params,
        wr: Number(m.winRate.toFixed(4)),
        ret: Number(m.totalReturn.toFixed(4)),
        n: m.tradeCount,
        mdd: Number(m.maxDrawdown.toFixed(4)),
        score: Number(compositeScore(m).toFixed(4)),
        passed,
        preferN: passed && m.tradeCount >= PREFERRED_MIN_TRADES,
        failReasons,
      });
      console.error(
        `${passed ? "KEEP" : "DEMOTE"} ${tf} ${r.id} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% n=${m.tradeCount} mdd=${(m.maxDrawdown * 100).toFixed(1)}%`,
      );
    }
  }

  // Prefer shorter TFs first in learn order
  const learnTfs = ["1m", "5m", "15m", "30m", "1h", "4h"];
  const learnRows: Array<Record<string, unknown>> = [];
  for (const tf of learnTfs) {
    for (const c of unique) {
      const m = backtestRule(barsByTf[tf], c.ruleId, c.params as never);
      const { passed, failReasons } = checkFloors(m, floors);
      const row = {
        tf,
        note: c.note,
        source: c.source,
        ruleId: c.ruleId,
        params: c.params,
        wr: Number(m.winRate.toFixed(4)),
        ret: Number(m.totalReturn.toFixed(4)),
        n: m.tradeCount,
        mdd: Number(m.maxDrawdown.toFixed(4)),
        score: Number(compositeScore(m).toFixed(4)),
        passed,
        preferN: passed && m.tradeCount >= PREFERRED_MIN_TRADES,
        alreadyOn: alreadyEnabled(tf, c.ruleId, c.params),
        failReasons,
      };
      learnRows.push(row);
      if (passed && !row.alreadyOn && row.preferN) {
        console.error(
          `NEW★ ${tf} ${c.source} ${c.note} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% n=${m.tradeCount}`,
        );
      }
    }
  }

  const demoteHard = actives.filter((a) => !a.passed);
  const newKeepers = learnRows
    .filter((r) => r.passed && !r.alreadyOn)
    .sort((a, b) => Number(b.score) - Number(a.score));

  // Prefer shorter TF: pick up to 2 new ruleIds per TF that beat or fill empty slots
  const promoteHints: Array<Record<string, unknown>> = [];
  for (const tf of learnTfs) {
    const pool = newKeepers.filter(
      (r) => r.tf === tf && r.preferN && Number(r.wr) >= 0.55,
    );
    const seen = new Set<string>();
    for (const r of pool) {
      const key = String(r.ruleId);
      if (seen.has(key)) continue;
      const activeSame = actives.filter(
        (a) => a.tf === tf && a.ruleId === r.ruleId && a.passed,
      ) as Array<{ score: number; ret: number }>;
      if (activeSame.length > 0) {
        const bestScore = Math.max(...activeSame.map((a) => a.score));
        const bestRet = Math.max(...activeSame.map((a) => a.ret));
        if (
          Number(r.score) < bestScore + 0.02 &&
          !(Number(r.ret) > bestRet + 0.001 && Number(r.wr) >= 0.55)
        ) {
          continue;
        }
      }
      seen.add(key);
      promoteHints.push(r);
      if (seen.size >= 2) break;
    }
  }

  // Also: HOLD consol if short TF passes floors and not already on
  const holdPassers = learnRows.filter(
    (r) =>
      r.passed &&
      r.preferN &&
      r.ruleId === "consol_break" &&
      (r.tf === "1m" || r.tf === "5m" || r.tf === "15m") &&
      !r.alreadyOn,
  );

  const bySource: Record<string, { learned: number; kept: number; dropped: number }> =
    {};
  for (const c of unique) {
    bySource[c.source] ??= { learned: 0, kept: 0, dropped: 0 };
    bySource[c.source].learned += 1;
  }
  for (const c of unique) {
    const candKept = learnRows.some(
      (r) =>
        r.source === c.source &&
        r.ruleId === c.ruleId &&
        JSON.stringify(r.params) === JSON.stringify(c.params) &&
        r.passed &&
        r.preferN,
    );
    if (candKept) bySource[c.source].kept += 1;
    else bySource[c.source].dropped += 1;
  }

  const outDir =
    "/cursor/stores/bc-b99bd4a7-78ba-47d8-af65-455fa72ffa8c/internal/yt-backtests";
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/pass79-learn17.json`;
  writeFileSync(
    path,
    JSON.stringify(
      {
        meta: {
          pass: 79,
          floors,
          preferredMinTrades: PREFERRED_MIN_TRADES,
          provider: "yahoo",
          asOf: new Date().toISOString(),
          datasets,
          candidateCount: unique.length,
          sources: [
            "web:matsutaka",
            "web:straderz",
            "web:zerokara",
            "web:freecharting",
            "web:okasan-ichimoku",
            "web:kawasaki",
            "web:oanda-panrolling",
            "web:click-chart",
            "web:click-trend",
            "web:zai-diamond",
            "web:zyro",
            "web:sakata-chart",
            "web:sakata-signal",
            "web:goforexhub",
            "web:fxpulses",
            "web:be4",
            "web:hiro-granville",
          ],
          excludedPrior6: [
            "TradeLIFE Zero",
            "IG 10 indicators",
            "外為どっとコム",
            "幻冬舎GO 7STEP",
            "BabyPips Elementary",
            "Investopedia S/R",
          ],
        },
        bySource,
        activeKeeps: actives.filter((a) => a.passed),
        demoteHard,
        promoteHints,
        holdPassers: holdPassers.slice(0, 20),
        newKeepersPreferN: newKeepers.filter((r) => r.preferN),
        learnAll: learnRows,
      },
      null,
      2,
    ),
  );

  console.log(
    JSON.stringify(
      {
        out: path,
        candidates: unique.length,
        demoteHard: demoteHard.length,
        newPreferN: newKeepers.filter((r) => r.preferN).length,
        promoteHints: promoteHints.map((r) => ({
          tf: r.tf,
          note: r.note,
          source: r.source,
          wr: r.wr,
          ret: r.ret,
          n: r.n,
          mdd: r.mdd,
          score: r.score,
          ruleId: r.ruleId,
          params: r.params,
        })),
        holdPassers: holdPassers.slice(0, 10).map((r) => ({
          tf: r.tf,
          note: r.note,
          wr: r.wr,
          ret: r.ret,
          n: r.n,
          params: r.params,
        })),
        topNew: newKeepers
          .filter((r) => r.preferN && Number(r.wr) >= 0.55)
          .slice(0, 40)
          .map((r) => ({
            tf: r.tf,
            note: r.note,
            source: r.source,
            wr: r.wr,
            ret: r.ret,
            n: r.n,
            mdd: r.mdd,
            score: r.score,
            ruleId: r.ruleId,
          })),
        bySource,
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
