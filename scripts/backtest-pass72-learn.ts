/**
 * Pass72: near-miss retest + short RSI + BB fine grid around live winners.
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
  // Short RSI variants (Connors-ish / scalp)
  {
    note: "RSI3 10/90",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 3, oversold: 10, overbought: 90 },
  },
  {
    note: "RSI3 20/80",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 3, oversold: 20, overbought: 80 },
  },
  {
    note: "RSI4 20/80",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 4, oversold: 20, overbought: 80 },
  },
  {
    note: "RSI4 30/70",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 4, oversold: 30, overbought: 70 },
  },
  {
    note: "RSI5 15/85",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 5, oversold: 15, overbought: 85 },
  },
  {
    note: "RSI5 25/75",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 5, oversold: 25, overbought: 75 },
  },
  {
    note: "RSI6 25/75",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 6, oversold: 25, overbought: 75 },
  },
  {
    note: "RSI7 20/80",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 7, oversold: 20, overbought: 80 },
  },
  {
    note: "RSI7 35/65",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 7, oversold: 35, overbought: 65 },
  },
  {
    note: "RSI8 20/80",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 8, oversold: 20, overbought: 80 },
  },
  {
    note: "RSI9 20/80",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 20, overbought: 80 },
  },
  {
    note: "RSI9 25/75",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 75 },
  },
  {
    note: "RSI9 30/70",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 30, overbought: 70 },
  },
  {
    note: "RSI11 30/70",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 11, oversold: 30, overbought: 70 },
  },
  {
    note: "RSI13 35/65",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 13, oversold: 35, overbought: 65 },
  },
  // BB fine grid around live winners
  {
    note: "BB10×1.2",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 10, mult: 1.2 },
  },
  {
    note: "BB10×1.8",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 10, mult: 1.8 },
  },
  {
    note: "BB10×2",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 10, mult: 2.0 },
  },
  {
    note: "BB12×1.5",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 12, mult: 1.5 },
  },
  {
    note: "BB14×1.5",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 14, mult: 1.5 },
  },
  {
    note: "BB15×2",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 15, mult: 2 },
  },
  {
    note: "BB18×2",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 18, mult: 2 },
  },
  {
    note: "BB20×2.2",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2.2 },
  },
  {
    note: "BB21×1.8",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 21, mult: 1.8 },
  },
  {
    note: "BB21×2.2",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2.2 },
  },
  {
    note: "BB25×2",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 25, mult: 2 },
  },
  {
    note: "BB25×2.5",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 25, mult: 2.5 },
  },
  {
    note: "BB30×1.5",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 30, mult: 1.5 },
  },
  {
    note: "BB30×2.5",
    source: "web:BB-fine",
    ruleId: "bb_touch",
    params: { period: 30, mult: 2.5 },
  },
  // FB fine around recent winners (40/48/55)
  {
    note: "FB LB35",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 35 },
  },
  {
    note: "FB LB38",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 38 },
  },
  {
    note: "FB LB42",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 42 },
  },
  {
    note: "FB LB44",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 44 },
  },
  {
    note: "FB LB46",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 46 },
  },
  {
    note: "FB LB47",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 47 },
  },
  {
    note: "FB LB49",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 49 },
  },
  {
    note: "FB LB50",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 50 },
  },
  {
    note: "FB LB52",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 52 },
  },
  {
    note: "FB LB53",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 53 },
  },
  {
    note: "FB LB54",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 54 },
  },
  {
    note: "FB LB56",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 56 },
  },
  {
    note: "FB LB58",
    source: "web:FB-fine",
    ruleId: "false_break",
    params: { lookback: 58 },
  },
  // Pass71 leftovers / near-misses
  {
    note: "P71 RSI9 25/75",
    source: "web:RSI-grid",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 75 },
  },
  {
    note: "P71 FB LB45",
    source: "web:FB-grid",
    ruleId: "false_break",
    params: { lookback: 45 },
  },
  {
    note: "P71 BB20×2",
    source: "web:BB-grid",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2 },
  },
  {
    note: "P71 BB21×2.5",
    source: "web:BB-grid",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2.5 },
  },
  {
    note: "P71 RSI14 mid50",
    source: "web:RSI-grid",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 45, overbought: 55 },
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
      if (passed && !row.alreadyOn && row.preferN && Number(row.wr) >= 0.55) {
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
          Number(r.score) < bestScore + 0.025 &&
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

  const outDir =
    "/cursor/stores/bc-b99bd4a7-78ba-47d8-af65-455fa72ffa8c/internal/yt-backtests";
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/pass72-learn.json`;
  writeFileSync(
    path,
    JSON.stringify(
      {
        meta: {
          pass: 72,
          floors,
          preferredMinTrades: PREFERRED_MIN_TRADES,
          provider: "yahoo",
          asOf: new Date().toISOString(),
          datasets,
          sources: ["short RSI", "BB fine grid", "FB fine around winners", "Pass71 leftovers"],
        },
        activeKeeps: actives.filter((a) => a.passed && !a.weak),
        demoteHard,
        demoteWeak,
        promoteHints,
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
        demoteHard,
        demoteWeak,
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
        topNew: newKeepers
          .filter((r) => r.preferN && Number(r.wr) >= 0.55)
          .slice(0, 25)
          .map((r) => ({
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
