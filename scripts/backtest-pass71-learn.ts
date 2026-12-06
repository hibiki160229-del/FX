/**
 * Pass71: BB squeeze grid + consol denser + FB-with-trend + Pass70 leftovers.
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
  // BB squeeze breakout grid (Rayner-style)
  {
    note: "Squeeze BB20×2 LB8",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 8 },
  },
  {
    note: "Squeeze BB20×2 LB12",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 12 },
  },
  {
    note: "Squeeze BB20×2 LB15",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 15 },
  },
  {
    note: "Squeeze BB20×2 LB20",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 20 },
  },
  {
    note: "Squeeze BB20×2 LB30",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 30 },
  },
  {
    note: "Squeeze BB20×1.5 LB10",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 1.5, lookback: 10 },
  },
  {
    note: "Squeeze BB20×1.5 LB20",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 1.5, lookback: 20 },
  },
  {
    note: "Squeeze BB10×2 LB10",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 10, mult: 2, lookback: 10 },
  },
  {
    note: "Squeeze BB10×2 LB20",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 10, mult: 2, lookback: 20 },
  },
  {
    note: "Squeeze BB14×2 LB14",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 14, mult: 2, lookback: 14 },
  },
  {
    note: "Squeeze BB21×2 LB21",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 21, mult: 2, lookback: 21 },
  },
  {
    note: "Squeeze BB30×2 LB20",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 30, mult: 2, lookback: 20 },
  },
  // Consol denser ATR sweep
  {
    note: "Consol 5/1.0",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 5, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  {
    note: "Consol 6/1.2",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 6, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "Consol 7/1.5",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 7, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "Consol 9/1.2",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 9, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "Consol 9/1.8",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 9, maxRangeAtr: 1.8, atrPeriod: 14 },
  },
  {
    note: "Consol 10/1.0",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 10, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  {
    note: "Consol 10/2.0",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 10, maxRangeAtr: 2.0, atrPeriod: 14 },
  },
  {
    note: "Consol 14/1.5",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 14, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "Consol 20/1.5",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 20, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  // FB with slow MA trend filter
  {
    note: "FB LB12+EMA50",
    source: "web:FB-trend",
    ruleId: "false_break",
    params: { lookback: 12, trendPeriod: 50, trendKind: "ema" },
  },
  {
    note: "FB LB20+EMA50",
    source: "web:FB-trend",
    ruleId: "false_break",
    params: { lookback: 20, trendPeriod: 50, trendKind: "ema" },
  },
  {
    note: "FB LB24+SMA100",
    source: "web:FB-trend",
    ruleId: "false_break",
    params: { lookback: 24, trendPeriod: 100, trendKind: "sma" },
  },
  {
    note: "FB LB32+EMA200",
    source: "web:FB-trend",
    ruleId: "false_break",
    params: { lookback: 32, trendPeriod: 200, trendKind: "ema" },
  },
  {
    note: "FB LB40+EMA100",
    source: "web:FB-trend",
    ruleId: "false_break",
    params: { lookback: 40, trendPeriod: 100, trendKind: "ema" },
  },
  {
    note: "FB LB48+SMA200",
    source: "web:FB-trend",
    ruleId: "false_break",
    params: { lookback: 48, trendPeriod: 200, trendKind: "sma" },
  },
  // Pass70 leftovers
  {
    note: "P70 RSI9 25/75",
    source: "web:RSI-grid",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 75 },
  },
  {
    note: "P70 FB LB45",
    source: "web:FB-grid",
    ruleId: "false_break",
    params: { lookback: 45 },
  },
  {
    note: "P70 FB LB55",
    source: "web:FB-grid",
    ruleId: "false_break",
    params: { lookback: 55 },
  },
  {
    note: "P70 BB20×2",
    source: "web:BB-grid",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2 },
  },
  {
    note: "P70 BB30×2",
    source: "web:BB-grid",
    ruleId: "bb_touch",
    params: { period: 30, mult: 2 },
  },
  {
    note: "P70 BB21×2.5",
    source: "web:BB-grid",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2.5 },
  },
  {
    note: "P70 RSI14 mid50",
    source: "web:RSI-grid",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 45, overbought: 55 },
  },
  {
    note: "P70 Inside+EMA9",
    source: "web:Rayner",
    ruleId: "inside_bar_break",
    params: { maPeriod: 9, maKind: "ema" },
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
  const path = `${outDir}/pass71-learn.json`;
  writeFileSync(
    path,
    JSON.stringify(
      {
        meta: {
          pass: 71,
          floors,
          preferredMinTrades: PREFERRED_MIN_TRADES,
          provider: "yahoo",
          asOf: new Date().toISOString(),
          datasets,
          sources: ["BB squeeze grid", "consol denser", "FB+trend", "Pass70 leftovers"],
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
