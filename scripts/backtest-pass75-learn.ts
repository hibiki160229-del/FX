/**
 * Pass75: ma_bounce enable hunt + RSI9 micro-grid + FB/BB near-miss + Pass74 leftovers.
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
  // ma_bounce enable hunt (off on all live packs)
  {
    note: "MA bounce SMA20",
    source: "web:ma-bounce",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "sma" },
  },
  {
    note: "MA bounce SMA50",
    source: "web:ma-bounce",
    ruleId: "ma_bounce",
    params: { period: 50, kind: "sma" },
  },
  {
    note: "MA bounce EMA20",
    source: "web:ma-bounce",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "ema" },
  },
  {
    note: "MA bounce EMA50",
    source: "web:ma-bounce",
    ruleId: "ma_bounce",
    params: { period: 50, kind: "ema" },
  },
  {
    note: "MA bounce SMA20+100",
    source: "web:ma-bounce",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "sma", trendPeriod: 100 },
  },
  {
    note: "MA bounce SMA20+200",
    source: "web:ma-bounce",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "sma", trendPeriod: 200 },
  },
  {
    note: "MA bounce EMA21+200",
    source: "web:ma-bounce",
    ruleId: "ma_bounce",
    params: { period: 21, kind: "ema", trendPeriod: 200 },
  },
  {
    note: "MA bounce SMA10+50",
    source: "web:ma-bounce",
    ruleId: "ma_bounce",
    params: { period: 10, kind: "sma", trendPeriod: 50 },
  },
  {
    note: "MA bounce SMA50+200",
    source: "web:ma-bounce",
    ruleId: "ma_bounce",
    params: { period: 50, kind: "sma", trendPeriod: 200 },
  },
  // RSI9 micro-grid (persistent 5m near-miss scoreΔ~0.022)
  {
    note: "RSI9 24/76",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 24, overbought: 76 },
  },
  {
    note: "RSI9 26/74",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 26, overbought: 74 },
  },
  {
    note: "RSI9 23/77",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 23, overbought: 77 },
  },
  {
    note: "RSI9 27/73",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 27, overbought: 73 },
  },
  {
    note: "RSI9 25/75",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 75 },
  },
  {
    note: "RSI9 28/72",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 28, overbought: 72 },
  },
  {
    note: "RSI9 22/78",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 22, overbought: 78 },
  },
  {
    note: "RSI9 20/80",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 20, overbought: 80 },
  },
  {
    note: "RSI10 24/76",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 10, oversold: 24, overbought: 76 },
  },
  {
    note: "RSI10 26/74",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 10, oversold: 26, overbought: 74 },
  },
  {
    note: "RSI10 28/72",
    source: "web:RSI9-micro",
    ruleId: "rsi_reversal",
    params: { period: 10, oversold: 28, overbought: 72 },
  },
  // FB near-miss micro (15m 47/55/56 vs FB48)
  {
    note: "FB LB46",
    source: "web:FB-near",
    ruleId: "false_break",
    params: { lookback: 46 },
  },
  {
    note: "FB LB47",
    source: "web:FB-near",
    ruleId: "false_break",
    params: { lookback: 47 },
  },
  {
    note: "FB LB53",
    source: "web:FB-near",
    ruleId: "false_break",
    params: { lookback: 53 },
  },
  {
    note: "FB LB54",
    source: "web:FB-near",
    ruleId: "false_break",
    params: { lookback: 54 },
  },
  {
    note: "FB LB55",
    source: "web:FB-near",
    ruleId: "false_break",
    params: { lookback: 55 },
  },
  {
    note: "FB LB56",
    source: "web:FB-near",
    ruleId: "false_break",
    params: { lookback: 56 },
  },
  {
    note: "FB LB57",
    source: "web:FB-near",
    ruleId: "false_break",
    params: { lookback: 57 },
  },
  {
    note: "FB LB58",
    source: "web:FB-near",
    ruleId: "false_break",
    params: { lookback: 58 },
  },
  // BB near-miss on 30m / others
  {
    note: "BB21×2.5",
    source: "web:BB-near",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2.5 },
  },
  {
    note: "BB21×2.2",
    source: "web:BB-near",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2.2 },
  },
  {
    note: "BB18×2.5",
    source: "web:BB-near",
    ruleId: "bb_touch",
    params: { period: 18, mult: 2.5 },
  },
  {
    note: "BB22×2.5",
    source: "web:BB-near",
    ruleId: "bb_touch",
    params: { period: 22, mult: 2.5 },
  },
  {
    note: "BB20×2.2",
    source: "web:BB-near",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2.2 },
  },
  // Pass74 leftovers
  {
    note: "P74 RSI4 30/70",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 4, oversold: 30, overbought: 70 },
  },
  {
    note: "P74 Consol 8/1.5",
    source: "web:consol-hunt",
    ruleId: "consol_break",
    params: { window: 8, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "P74 Consol 10/1.5",
    source: "web:consol-hunt",
    ruleId: "consol_break",
    params: { window: 10, maxRangeAtr: 1.5, atrPeriod: 14 },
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
  const path = `${outDir}/pass75-learn.json`;
  writeFileSync(
    path,
    JSON.stringify(
      {
        meta: {
          pass: 75,
          floors,
          preferredMinTrades: PREFERRED_MIN_TRADES,
          provider: "yahoo",
          asOf: new Date().toISOString(),
          datasets,
          sources: [
            "ma_bounce enable hunt",
            "RSI9 micro-grid",
            "FB/BB near-miss",
            "Pass74 leftovers",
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
