/**
 * Pass60 always-on learning: gaitame / TradeLIFE / YT leftovers + active demote recheck.
 * Floors: trades≥4, MDD≤25%, WR≥50%, totalReturn>0 (prefer n≥20). Yahoo USD/JPY.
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

const CANDIDATES: Cand[] = [
  // 外為どっとコム SMA guide
  {
    note: "gaitame MA20/100 GC",
    source: "web:gaitame",
    ruleId: "ma_cross",
    params: { fast: 20, slow: 100 },
  },
  {
    note: "gaitame MA5/20 short",
    source: "web:gaitame",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 20 },
  },
  {
    note: "gaitame MA10/50 mid",
    source: "web:gaitame",
    ruleId: "ma_cross",
    params: { fast: 10, slow: 50 },
  },
  {
    note: "gaitame MA25/75",
    source: "web:gaitame",
    ruleId: "ma_cross",
    params: { fast: 25, slow: 75 },
  },
  {
    note: "gaitame Granville bounce MA20",
    source: "web:gaitame",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "sma" },
  },
  {
    note: "gaitame Granville bounce MA75",
    source: "web:gaitame",
    ruleId: "ma_bounce",
    params: { period: 75, kind: "sma" },
  },
  {
    note: "gaitame BB21×2 (GFX default period)",
    source: "web:gaitame",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2 },
  },
  {
    note: "gaitame BB21×2.5",
    source: "web:gaitame",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2.5 },
  },
  {
    note: "gaitame BB21×1 mean-rev tight",
    source: "web:gaitame",
    ruleId: "bb_touch",
    params: { period: 21, mult: 1 },
  },
  {
    note: "gaitame vol-BO ≈ squeeze LB12 ×2",
    source: "web:gaitame",
    ruleId: "bb_squeeze_break",
    params: { period: 21, mult: 2, lookback: 12 },
  },
  {
    note: "gaitame vol-BO ≈ squeeze LB20 ×2",
    source: "web:gaitame",
    ruleId: "bb_squeeze_break",
    params: { period: 21, mult: 2, lookback: 20 },
  },
  {
    note: "gaitame headfake ≈ FB LB14",
    source: "web:gaitame",
    ruleId: "false_break",
    params: { lookback: 14 },
  },
  {
    note: "gaitameonline RSI9 30/70",
    source: "web:gaitameonline",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 30, overbought: 70 },
  },
  {
    note: "gaitameonline RSI14 20/80",
    source: "web:gaitameonline",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 20, overbought: 80 },
  },
  {
    note: "gaitame RSI+MA filter FB12+SMA50",
    source: "web:gaitame",
    ruleId: "false_break",
    params: { lookback: 12, trendPeriod: 50, trendKind: "sma" },
  },
  // TradeLIFE Zero — squeeze then break (already similar); BB×3 extreme
  {
    note: "TradeLIFE BB20×3 extreme",
    source: "web:TradeLIFE",
    ruleId: "bb_touch",
    params: { period: 20, mult: 3 },
  },
  {
    note: "TradeLIFE squeeze LB14",
    source: "web:TradeLIFE",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 14 },
  },
  // YT leftover soft → encode
  {
    note: "FXism MA5/12 desk-old",
    source: "youtube",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 12 },
  },
  {
    note: "オリー EMA9/21",
    source: "youtube",
    ruleId: "ema_cross",
    params: { fast: 9, slow: 21 },
  },
  {
    note: "トレスタ consol 4/1.2",
    source: "youtube",
    ruleId: "consol_break",
    params: { window: 4, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "迷晴れ consol 11/1.5",
    source: "youtube",
    ruleId: "consol_break",
    params: { window: 11, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "Rayner IB+SMA10",
    source: "youtube",
    ruleId: "inside_bar_break",
    params: { maPeriod: 10, maKind: "sma" },
  },
  {
    note: "クロユキ swing LB30",
    source: "youtube",
    ruleId: "swing_break",
    params: { lookback: 30 },
  },
  {
    note: "FX王子 FB LB18",
    source: "youtube",
    ruleId: "false_break",
    params: { lookback: 18 },
  },
  {
    note: "JIN MACD 12/26/9",
    source: "youtube",
    ruleId: "macd_hist_flip",
    params: { fast: 12, slow: 26, signal: 9 },
  },
];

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
      const weak = passed && (m.winRate < 0.55 || m.totalReturn < 0.0005);
      actives.push({
        tf,
        ruleId: r.id,
        params: r.params,
        wr: Number(m.winRate.toFixed(4)),
        ret: Number(m.totalReturn.toFixed(4)),
        n: m.tradeCount,
        score: Number(compositeScore(m).toFixed(4)),
        passed,
        preferN: passed && m.tradeCount >= PREFERRED_MIN_TRADES,
        weak,
        failReasons,
      });
      console.error(
        `${passed ? (weak ? "WEAK" : "KEEP") : "DEMOTE"} ${tf} ${r.id} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% n=${m.tradeCount}`,
      );
    }
  }

  const learnTfs = ["1m", "5m", "15m", "30m", "1h", "4h"];
  const learnRows: Array<Record<string, unknown>> = [];
  for (const tf of learnTfs) {
    for (const c of CANDIDATES) {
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
        score: Number(compositeScore(m).toFixed(4)),
        passed,
        preferN: passed && m.tradeCount >= PREFERRED_MIN_TRADES,
        alreadyOn: alreadyEnabled(tf, c.ruleId, c.params),
        failReasons,
      };
      learnRows.push(row);
      if (passed && !row.alreadyOn && row.preferN) {
        console.error(
          `NEW★ ${tf} ${c.note} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% n=${m.tradeCount}`,
        );
      }
    }
  }

  const demoteHard = actives.filter((a) => !a.passed);
  const demoteWeak = actives.filter((a) => a.weak);
  const newKeepers = learnRows
    .filter((r) => r.passed && !r.alreadyOn)
    .sort((a, b) => Number(b.score) - Number(a.score));

  const promoteHints: Array<Record<string, unknown>> = [];
  for (const tf of learnTfs) {
    const pool = newKeepers.filter((r) => r.tf === tf && r.preferN);
    const seen = new Set<string>();
    for (const r of pool) {
      const key = String(r.ruleId);
      if (seen.has(key)) continue;
      const activeSame = actives.filter(
        (a) => a.tf === tf && a.ruleId === r.ruleId && a.passed,
      ) as Array<{ score: number }>;
      if (activeSame.length > 0) {
        const best = Math.max(...activeSame.map((a) => a.score));
        if (Number(r.score) < best + 0.025) continue;
      }
      seen.add(key);
      promoteHints.push(r);
      if (seen.size >= 2) break;
    }
  }

  const outDir =
    "/cursor/stores/bc-b99bd4a7-78ba-47d8-af65-455fa72ffa8c/internal/yt-backtests";
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/pass60-learn.json`;
  const summary = {
    meta: {
      pass: 60,
      floors,
      preferredMinTrades: PREFERRED_MIN_TRADES,
      provider: "yahoo",
      asOf: new Date().toISOString(),
      datasets,
      sources: ["gaitame SMA/BB", "gaitameonline RSI", "TradeLIFE", "YT leftovers"],
    },
    activeKeeps: actives.filter((a) => a.passed && !a.weak),
    demoteHard,
    demoteWeak,
    promoteHints,
    newKeepersPreferN: newKeepers.filter((r) => r.preferN),
  };
  writeFileSync(path, JSON.stringify({ ...summary, learnAll: learnRows }, null, 2));
  console.log(
    JSON.stringify(
      {
        out: path,
        demoteHard,
        demoteWeak: demoteWeak.map((a) => ({
          tf: a.tf,
          ruleId: a.ruleId,
          wr: a.wr,
          ret: a.ret,
          n: a.n,
        })),
        promoteHints: promoteHints.map((r) => ({
          tf: r.tf,
          note: r.note,
          wr: r.wr,
          ret: r.ret,
          n: r.n,
          score: r.score,
          ruleId: r.ruleId,
          params: r.params,
        })),
        topNew: newKeepers.filter((r) => r.preferN).slice(0, 20).map((r) => ({
          tf: r.tf,
          note: r.note,
          wr: r.wr,
          ret: r.ret,
          n: r.n,
          score: r.score,
        })),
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
