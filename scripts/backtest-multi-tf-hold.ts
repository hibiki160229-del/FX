/**
 * Re-backtest desk core + HOLD extras on 5m/15m/30m (+ H1 control).
 * Floors unchanged: WR≥50%, ret>0, n≥4, MDD≤25% (prefer n≥20). Yahoo USD/JPY.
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
import { DEFAULT_RULE_SET } from "../src/lib/signals/definitions";

type Cand = {
  note: string;
  ruleId: RuleId;
  params: RuleParams[RuleId];
  /** Skip on 5m (16k bars) — nested swing scans are O(n·L²). */
  slow?: boolean;
};

const CANDIDATES: Cand[] = [
  {
    note: "desk RSI14 30/70",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 30, overbought: 70 },
  },
  {
    note: "desk BB20×2.5",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2.5 },
  },
  {
    note: "desk FB LB12",
    ruleId: "false_break",
    params: { lookback: 12 },
  },
  {
    note: "desk double_bottom",
    ruleId: "double_bottom_break",
    params: {
      lookback: 48,
      minSeparation: 6,
      maxSeparation: 36,
      troughTolerancePct: 0.0018,
      necklineBufferAtr: 0.08,
      atrPeriod: 14,
    },
    slow: true,
  },
  {
    note: "desk double_top",
    ruleId: "double_top_break",
    params: {
      lookback: 48,
      minSeparation: 6,
      maxSeparation: 36,
      peakTolerancePct: 0.0018,
      necklineBufferAtr: 0.08,
      atrPeriod: 14,
    },
    slow: true,
  },
  {
    note: "pack BB×1",
    ruleId: "bb_touch",
    params: { period: 20, mult: 1 },
  },
  {
    note: "pack BB×1.5",
    ruleId: "bb_touch",
    params: { period: 20, mult: 1.5 },
  },
  {
    note: "pack FB LB50",
    ruleId: "false_break",
    params: { lookback: 50 },
  },
  {
    note: "pack FB LB30",
    ruleId: "false_break",
    params: { lookback: 30 },
  },
  {
    note: "pack consol 6/1.2",
    ruleId: "consol_break",
    params: { window: 6, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "HOLD consol 10/1.2",
    ruleId: "consol_break",
    params: { window: 10, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "HOLD consol 10/1.5",
    ruleId: "consol_break",
    params: { window: 10, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "HOLD consol 8/1.5",
    ruleId: "consol_break",
    params: { window: 8, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "HOLD consol 5/1.2",
    ruleId: "consol_break",
    params: { window: 5, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "HOLD FB LB8",
    ruleId: "false_break",
    params: { lookback: 8 },
  },
  {
    note: "HOLD FB LB10",
    ruleId: "false_break",
    params: { lookback: 10 },
  },
  {
    note: "HOLD FB LB16",
    ruleId: "false_break",
    params: { lookback: 16 },
  },
  {
    note: "HOLD FB LB20",
    ruleId: "false_break",
    params: { lookback: 20 },
  },
  {
    note: "HOLD squeeze LB8",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 8 },
  },
  {
    note: "HOLD squeeze LB12",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 12 },
  },
  {
    note: "HOLD squeeze LB20",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 20 },
  },
];

const TFS: Array<{ key: string; range: string; interval: string }> = [
  { key: "5m", range: "60d", interval: "5m" },
  { key: "15m", range: "60d", interval: "15m" },
  { key: "30m", range: "60d", interval: "30m" },
  { key: "1h", range: "1y", interval: "1h" },
];

async function main() {
  const floors = DEFAULT_SCORE_FLOORS;
  const results: Array<Record<string, unknown>> = [];

  for (const tf of TFS) {
    const ohlcv = await fetchUsdJpyOhlcv(tf.range, tf.interval);
    console.error(`loaded ${tf.key}: ${ohlcv.bars.length} src=${ohlcv.source}`);
    for (const c of CANDIDATES) {
      // Skip nested double-bottom/top on dense 5m (still test on 15m+)
      if (c.slow && tf.key === "5m") {
        console.error(`  skip slow ${c.note} on ${tf.key}`);
        continue;
      }
      const t0 = Date.now();
      const m = backtestRule(ohlcv.bars, c.ruleId, c.params as never);
      const { passed, failReasons } = checkFloors(m, floors);
      console.error(
        `  ${c.note}: n=${m.tradeCount} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% ${passed ? "PASS" : "FAIL"} ${Date.now() - t0}ms`,
      );
      results.push({
        tf: tf.key,
        note: c.note,
        ruleId: c.ruleId,
        params: c.params,
        bars: ohlcv.bars.length,
        source: ohlcv.source,
        wr: Number(m.winRate.toFixed(4)),
        ret: Number(m.totalReturn.toFixed(4)),
        n: m.tradeCount,
        dd: Number(m.maxDrawdown.toFixed(4)),
        score: Number(compositeScore(m).toFixed(4)),
        passed,
        preferN: passed && m.tradeCount >= PREFERRED_MIN_TRADES,
        failReasons,
      });
    }
  }

  const passed = results.filter((r) => r.passed);
  const byTf: Record<string, unknown[]> = {};
  for (const r of passed) {
    const tf = String(r.tf);
    (byTf[tf] ??= []).push(r);
  }
  for (const tf of Object.keys(byTf)) {
    byTf[tf].sort(
      (a, b) =>
        Number((b as { score: number }).score) -
        Number((a as { score: number }).score),
    );
  }

  const deskH1 = results.filter(
    (r) =>
      r.tf === "1h" &&
      DEFAULT_RULE_SET.rules.some(
        (d) =>
          d.enabled &&
          d.id === r.ruleId &&
          JSON.stringify(d.params) === JSON.stringify(r.params),
      ),
  );

  const out = {
    meta: {
      floors,
      preferredMinTrades: PREFERRED_MIN_TRADES,
      provider: "yahoo",
      asOf: new Date().toISOString(),
      floorsUnchanged: true,
      deskH1,
    },
    passedByTf: byTf,
    all: results,
  };

  const outDir =
    "/cursor/stores/bc-b99bd4a7-78ba-47d8-af65-455fa72ffa8c/internal/yt-backtests";
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/multi-tf-hold-promote-20261130.json`;
  writeFileSync(path, JSON.stringify(out, null, 2));

  for (const tf of ["5m", "15m", "30m", "1h"]) {
    console.log(`\n=== ${tf} PASS ===`);
    for (const r of byTf[tf] ?? []) {
      const row = r as {
        note: string;
        wr: number;
        ret: number;
        n: number;
        score: number;
        preferN: boolean;
      };
      console.log(
        `${row.preferN ? "★" : "·"} ${row.note} wr=${(row.wr * 100).toFixed(1)}% ret=${(row.ret * 100).toFixed(2)}% n=${row.n} score=${row.score}`,
      );
    }
  }
  console.log("\nout:", path);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
