/**
 * Pass61: 幻冬舎GO 7STEP + BB21 guides + YT leftovers; active demote recheck.
 * Floors: trades≥4, MDD≤25%, WR≥50%, totalReturn>0 (prefer n≥20). Yahoo USD/JPY.
 * Stated TF for 7STEP: 15m (+ H1/4h confirm) — BT thickly on 15m, also short TFs.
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
  // GO 7STEP — USDJPY 15m SMA5/30 GC + RSI30 bounce (encode parts)
  {
    note: "GO7STEP MA5/30 GC (15m stated)",
    source: "web:GO",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 30 },
  },
  {
    note: "GO7STEP MA5 bounce +30 trend",
    source: "web:GO",
    ruleId: "ma_bounce",
    params: { period: 5, kind: "sma", trendPeriod: 30 },
  },
  {
    note: "GO7STEP MA30 bounce",
    source: "web:GO",
    ruleId: "ma_bounce",
    params: { period: 30, kind: "sma" },
  },
  {
    note: "GO7STEP RSI14 30/70 (STEP4)",
    source: "web:GO",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 30, overbought: 70 },
  },
  {
    note: "GO7STEP RSI9 30/70",
    source: "web:GO",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 30, overbought: 70 },
  },
  {
    note: "GO BB21×2 touch (guide)",
    source: "web:GO",
    ruleId: "bb_touch",
    params: { period: 21, mult: 2 },
  },
  {
    note: "GO BB21×3 extreme",
    source: "web:GO",
    ruleId: "bb_touch",
    params: { period: 21, mult: 3 },
  },
  {
    note: "GO BB21×1 mid reversion",
    source: "web:GO",
    ruleId: "bb_touch",
    params: { period: 21, mult: 1 },
  },
  {
    note: "GO squeeze→BO LB12 BB21",
    source: "web:GO",
    ruleId: "bb_squeeze_break",
    params: { period: 21, mult: 2, lookback: 12 },
  },
  {
    note: "GO squeeze→BO LB21 BB21",
    source: "web:GO",
    ruleId: "bb_squeeze_break",
    params: { period: 21, mult: 2, lookback: 21 },
  },
  {
    note: "GO MACD 12/26/9",
    source: "web:GO",
    ruleId: "macd_hist_flip",
    params: { fast: 12, slow: 26, signal: 9 },
  },
  {
    note: "GO SMA200 bounce (daily mid)",
    source: "web:GO",
    ruleId: "ma_bounce",
    params: { period: 200, kind: "sma" },
  },
  {
    note: "GO FB after fake BO LB15",
    source: "web:GO",
    ruleId: "false_break",
    params: { lookback: 15 },
  },
  {
    note: "GO consol after squeeze 8/1.2",
    source: "web:GO",
    ruleId: "consol_break",
    params: { window: 8, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  // YT leftovers
  {
    note: "水島 swing LB40",
    source: "youtube",
    ruleId: "swing_break",
    params: { lookback: 40 },
  },
  {
    note: "FXism MA5/25",
    source: "youtube",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 25 },
  },
  {
    note: "オリー EMA8/21",
    source: "youtube",
    ruleId: "ema_cross",
    params: { fast: 8, slow: 21 },
  },
  {
    note: "トレスタ FB LB7",
    source: "youtube",
    ruleId: "false_break",
    params: { lookback: 7 },
  },
  {
    note: "迷晴れ consol 12/1.5",
    source: "youtube",
    ruleId: "consol_break",
    params: { window: 12, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "クロユキ RSI8 25/75",
    source: "youtube",
    ruleId: "rsi_reversal",
    params: { period: 8, oversold: 25, overbought: 75 },
  },
  {
    note: "Rayner IB no MA",
    source: "youtube",
    ruleId: "inside_bar_break",
    params: {},
  },
  {
    note: "JIN EMA12/26",
    source: "youtube",
    ruleId: "ema_cross",
    params: { fast: 12, slow: 26 },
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
      ) as Array<{ score: number; ret: number }>;
      if (activeSame.length > 0) {
        const bestScore = Math.max(...activeSame.map((a) => a.score));
        const bestRet = Math.max(...activeSame.map((a) => a.ret));
        // Require score beat OR clear return beat with WR≥55%
        if (
          Number(r.score) < bestScore + 0.025 &&
          !(Number(r.ret) > bestRet + 0.001 && Number(r.wr) >= 0.55)
        ) {
          continue;
        }
      }
      if (Number(r.wr) < 0.55) continue; // skip weak-WR fills
      seen.add(key);
      promoteHints.push(r);
      if (seen.size >= 2) break;
    }
  }

  const outDir =
    "/cursor/stores/bc-b99bd4a7-78ba-47d8-af65-455fa72ffa8c/internal/yt-backtests";
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/pass61-learn.json`;
  writeFileSync(
    path,
    JSON.stringify(
      {
        meta: {
          pass: 61,
          floors,
          preferredMinTrades: PREFERRED_MIN_TRADES,
          provider: "yahoo",
          asOf: new Date().toISOString(),
          datasets,
          sources: ["gentosha-GO 7STEP", "GO BB21", "YT leftovers"],
          statedTf: "15m (GO7STEP)",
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
        demoteWeak: demoteWeak.map((a) => ({
          tf: a.tf,
          ruleId: a.ruleId,
          params: a.params,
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
        topNew15m: newKeepers
          .filter((r) => r.tf === "15m" && r.preferN)
          .slice(0, 12)
          .map((r) => ({
            note: r.note,
            wr: r.wr,
            ret: r.ret,
            n: r.n,
            score: r.score,
          })),
        topNew: newKeepers
          .filter((r) => r.preferN)
          .slice(0, 20)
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
