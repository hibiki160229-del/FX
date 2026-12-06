/**
 * Pass70: swing_break grid + ma_cross + Pass69 near-miss leftovers.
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
  // Swing-break lookback grid (structure BO)
  {
    note: "Swing LB8",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 8 },
  },
  {
    note: "Swing LB10",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 10 },
  },
  {
    note: "Swing LB12",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 12 },
  },
  {
    note: "Swing LB14",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 14 },
  },
  {
    note: "Swing LB16",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 16 },
  },
  {
    note: "Swing LB20",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 20 },
  },
  {
    note: "Swing LB24",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 24 },
  },
  {
    note: "Swing LB26",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 26 },
  },
  {
    note: "Swing LB30",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 30 },
  },
  {
    note: "Swing LB40",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 40 },
  },
  {
    note: "Swing LB50",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 50 },
  },
  {
    note: "Swing LB55",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 55 },
  },
  {
    note: "Swing LB80",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 80 },
  },
  {
    note: "Swing LB100",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 100 },
  },
  {
    note: "Swing LB20+EMA50",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 20, trendPeriod: 50, trendKind: "ema" },
  },
  {
    note: "Swing LB20+SMA200",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 20, trendPeriod: 200, trendKind: "sma" },
  },
  {
    note: "Swing LB26+EMA52",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 26, trendPeriod: 52, trendKind: "ema" },
  },
  {
    note: "Swing LB50+EMA200",
    source: "web:swing-grid",
    ruleId: "swing_break",
    params: { lookback: 50, trendPeriod: 200, trendKind: "ema" },
  },
  // MA cross variants
  {
    note: "MA5/20 sma",
    source: "web:ma-cross",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 20 },
  },
  {
    note: "MA5/20 ema",
    source: "web:ema-cross",
    ruleId: "ema_cross",
    params: { fast: 5, slow: 20 },
  },
  {
    note: "MA8/21 sma",
    source: "web:ma-cross",
    ruleId: "ma_cross",
    params: { fast: 8, slow: 21 },
  },
  {
    note: "MA8/21 ema",
    source: "web:ema-cross",
    ruleId: "ema_cross",
    params: { fast: 8, slow: 21 },
  },
  {
    note: "MA9/21 sma",
    source: "web:ma-cross",
    ruleId: "ma_cross",
    params: { fast: 9, slow: 21 },
  },
  {
    note: "MA9/21 ema",
    source: "web:ema-cross",
    ruleId: "ema_cross",
    params: { fast: 9, slow: 21 },
  },
  {
    note: "MA10/30 sma",
    source: "web:ma-cross",
    ruleId: "ma_cross",
    params: { fast: 10, slow: 30 },
  },
  {
    note: "MA10/30 ema",
    source: "web:ema-cross",
    ruleId: "ema_cross",
    params: { fast: 10, slow: 30 },
  },
  {
    note: "MA12/26 sma",
    source: "web:ma-cross",
    ruleId: "ma_cross",
    params: { fast: 12, slow: 26 },
  },
  {
    note: "MA12/26 ema",
    source: "web:ema-cross",
    ruleId: "ema_cross",
    params: { fast: 12, slow: 26 },
  },
  {
    note: "MA20/50 sma",
    source: "web:ma-cross",
    ruleId: "ma_cross",
    params: { fast: 20, slow: 50 },
  },
  {
    note: "MA20/50 ema",
    source: "web:ema-cross",
    ruleId: "ema_cross",
    params: { fast: 20, slow: 50 },
  },
  {
    note: "MA50/200 sma",
    source: "web:ma-cross",
    ruleId: "ma_cross",
    params: { fast: 50, slow: 200 },
  },
  {
    note: "MA50/200 ema",
    source: "web:ema-cross",
    ruleId: "ema_cross",
    params: { fast: 50, slow: 200 },
  },
  // Pass69 near-miss leftovers
  {
    note: "P69 RSI9 25/75",
    source: "web:RSI-grid",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 75 },
  },
  {
    note: "P69 FB LB48",
    source: "web:FB-grid",
    ruleId: "false_break",
    params: { lookback: 48 },
  },
  {
    note: "P69 BB30×2",
    source: "web:BB-grid",
    ruleId: "bb_touch",
    params: { period: 30, mult: 2 },
  },
  {
    note: "P69 BB21×2.5",
    source: "web:BB-grid",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2.5 },
  },
  {
    note: "P69 BB20×2",
    source: "web:BB-grid",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2 },
  },
  {
    note: "P69 RSI14 mid50",
    source: "web:RSI-grid",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 45, overbought: 55 },
  },
  {
    note: "P69 FB LB45",
    source: "web:FB-grid",
    ruleId: "false_break",
    params: { lookback: 45 },
  },
  {
    note: "P69 Inside+EMA9",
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
  const path = `${outDir}/pass70-learn.json`;
  writeFileSync(
    path,
    JSON.stringify(
      {
        meta: {
          pass: 70,
          floors,
          preferredMinTrades: PREFERRED_MIN_TRADES,
          provider: "yahoo",
          asOf: new Date().toISOString(),
          datasets,
          sources: ["swing_break grid", "ma/ema cross", "Pass69 near-miss leftovers"],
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
