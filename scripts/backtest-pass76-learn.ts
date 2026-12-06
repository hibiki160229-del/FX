/**
 * Pass76: 4h BB fine around 22×2.5 + RSI asymmetric + inside_bar hunt + P75 leftovers.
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
  // 4h BB fine around Pass75 champion BB22×2.5
  {
    note: "BB21×2.5",
    source: "web:BB-4h-fine",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2.5 },
  },
  {
    note: "BB22×2.2",
    source: "web:BB-4h-fine",
    ruleId: "bb_touch",
    params: { period: 22, mult: 2.2 },
  },
  {
    note: "BB22×2.5",
    source: "web:BB-4h-fine",
    ruleId: "bb_touch",
    params: { period: 22, mult: 2.5 },
  },
  {
    note: "BB22×2.8",
    source: "web:BB-4h-fine",
    ruleId: "bb_touch",
    params: { period: 22, mult: 2.8 },
  },
  {
    note: "BB23×2.5",
    source: "web:BB-4h-fine",
    ruleId: "bb_touch",
    params: { period: 23, mult: 2.5 },
  },
  {
    note: "BB24×2.5",
    source: "web:BB-4h-fine",
    ruleId: "bb_touch",
    params: { period: 24, mult: 2.5 },
  },
  {
    note: "BB20×2.5",
    source: "web:BB-4h-fine",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2.5 },
  },
  {
    note: "BB25×2.5",
    source: "web:BB-4h-fine",
    ruleId: "bb_touch",
    params: { period: 25, mult: 2.5 },
  },
  {
    note: "BB22×3",
    source: "web:BB-4h-fine",
    ruleId: "bb_touch",
    params: { period: 22, mult: 3 },
  },
  // RSI asymmetric / Connors-ish (persistent 5m near-miss)
  {
    note: "RSI10 26/74",
    source: "web:RSI-asym",
    ruleId: "rsi_reversal",
    params: { period: 10, oversold: 26, overbought: 74 },
  },
  {
    note: "RSI10 25/78",
    source: "web:RSI-asym",
    ruleId: "rsi_reversal",
    params: { period: 10, oversold: 25, overbought: 78 },
  },
  {
    note: "RSI10 22/75",
    source: "web:RSI-asym",
    ruleId: "rsi_reversal",
    params: { period: 10, oversold: 22, overbought: 75 },
  },
  {
    note: "RSI9 25/78",
    source: "web:RSI-asym",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 78 },
  },
  {
    note: "RSI9 22/75",
    source: "web:RSI-asym",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 22, overbought: 75 },
  },
  {
    note: "RSI9 26/74",
    source: "web:RSI-asym",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 26, overbought: 74 },
  },
  {
    note: "RSI8 24/76",
    source: "web:RSI-asym",
    ruleId: "rsi_reversal",
    params: { period: 8, oversold: 24, overbought: 76 },
  },
  {
    note: "RSI8 26/74",
    source: "web:RSI-asym",
    ruleId: "rsi_reversal",
    params: { period: 8, oversold: 26, overbought: 74 },
  },
  {
    note: "RSI11 25/75",
    source: "web:RSI-asym",
    ruleId: "rsi_reversal",
    params: { period: 11, oversold: 25, overbought: 75 },
  },
  {
    note: "RSI11 28/72",
    source: "web:RSI-asym",
    ruleId: "rsi_reversal",
    params: { period: 11, oversold: 28, overbought: 72 },
  },
  // inside_bar enable hunt
  {
    note: "Inside bare",
    source: "web:inside-hunt",
    ruleId: "inside_bar_break",
    params: {},
  },
  {
    note: "Inside SMA10",
    source: "web:inside-hunt",
    ruleId: "inside_bar_break",
    params: { maPeriod: 10, maKind: "sma" },
  },
  {
    note: "Inside EMA10",
    source: "web:inside-hunt",
    ruleId: "inside_bar_break",
    params: { maPeriod: 10, maKind: "ema" },
  },
  {
    note: "Inside SMA20",
    source: "web:inside-hunt",
    ruleId: "inside_bar_break",
    params: { maPeriod: 20, maKind: "sma" },
  },
  {
    note: "Inside EMA21",
    source: "web:inside-hunt",
    ruleId: "inside_bar_break",
    params: { maPeriod: 21, maKind: "ema" },
  },
  {
    note: "Inside SMA50",
    source: "web:inside-hunt",
    ruleId: "inside_bar_break",
    params: { maPeriod: 50, maKind: "sma" },
  },
  // FB near-miss + light trend
  {
    note: "FB LB47",
    source: "web:FB-near",
    ruleId: "false_break",
    params: { lookback: 47 },
  },
  {
    note: "FB LB56",
    source: "web:FB-near",
    ruleId: "false_break",
    params: { lookback: 56 },
  },
  {
    note: "FB LB48+SMA100",
    source: "web:FB-trend",
    ruleId: "false_break",
    params: { lookback: 48, trendPeriod: 100, trendKind: "sma" },
  },
  {
    note: "FB LB49+EMA100",
    source: "web:FB-trend",
    ruleId: "false_break",
    params: { lookback: 49, trendPeriod: 100, trendKind: "ema" },
  },
  {
    note: "FB LB40+SMA200",
    source: "web:FB-trend",
    ruleId: "false_break",
    params: { lookback: 40, trendPeriod: 200, trendKind: "sma" },
  },
  // Pass75 leftovers
  {
    note: "P75 RSI4 30/70",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 4, oversold: 30, overbought: 70 },
  },
  {
    note: "P75 RSI9 25/75",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 75 },
  },
  {
    note: "P75 BB10×2",
    source: "web:BB-near",
    ruleId: "bb_touch",
    params: { period: 10, mult: 2 },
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
  const path = `${outDir}/pass76-learn.json`;
  writeFileSync(
    path,
    JSON.stringify(
      {
        meta: {
          pass: 76,
          floors,
          preferredMinTrades: PREFERRED_MIN_TRADES,
          provider: "yahoo",
          asOf: new Date().toISOString(),
          datasets,
          sources: [
            "4h BB fine around 22×2.5",
            "RSI asymmetric",
            "inside_bar enable hunt",
            "FB near/trend",
            "Pass75 leftovers",
          ],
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
            ruleId: r.ruleId,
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
