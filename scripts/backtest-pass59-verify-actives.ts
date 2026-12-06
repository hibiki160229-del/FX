/**
 * Verify Pass59 packs after demote/promote on Yahoo (all TFs incl 4h/1d).
 */
import { mkdirSync, writeFileSync } from "fs";
import { fetchUsdJpyOhlcv } from "../src/lib/data/fetch-ohlcv";
import { backtestRule } from "../src/lib/analysis/backtest";
import { checkFloors, compositeScore } from "../src/lib/analysis/score";
import {
  DEFAULT_SCORE_FLOORS,
  PREFERRED_MIN_TRADES,
} from "../src/lib/analysis/types";
import { RULE_SETS_BY_INTERVAL } from "../src/lib/signals/definitions";
import type { OhlcvBar } from "../src/lib/types";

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

const TFS = [
  { key: "1m", range: "7d", interval: "1m" },
  { key: "5m", range: "60d", interval: "5m" },
  { key: "15m", range: "60d", interval: "15m" },
  { key: "30m", range: "60d", interval: "30m" },
  { key: "1h", range: "1y", interval: "1h" },
  { key: "4h", range: "1y", interval: "1h", agg: true as const },
  { key: "1d", range: "1y", interval: "1d" },
];

async function main() {
  const floors = DEFAULT_SCORE_FLOORS;
  const rows: Array<Record<string, unknown>> = [];

  for (const tf of TFS) {
    const ohlcv = await fetchUsdJpyOhlcv(tf.range, tf.interval);
    const bars = "agg" in tf && tf.agg ? agg4h(ohlcv.bars) : ohlcv.bars;
    console.error(`loaded ${tf.key}: ${bars.length} src=${ohlcv.source}`);
    const set = RULE_SETS_BY_INTERVAL[tf.key];
    for (const r of set.rules.filter((x) => x.enabled)) {
      const m = backtestRule(bars, r.id, r.params as never);
      const { passed, failReasons } = checkFloors(m, floors);
      rows.push({
        tf: tf.key,
        ruleId: r.id,
        params: r.params,
        wr: Number(m.winRate.toFixed(4)),
        ret: Number(m.totalReturn.toFixed(4)),
        n: m.tradeCount,
        dd: Number(m.maxDrawdown.toFixed(4)),
        score: Number(compositeScore(m).toFixed(4)),
        passed,
        preferN: passed && m.tradeCount >= PREFERRED_MIN_TRADES,
        failReasons,
      });
      console.error(
        `${passed ? "PASS" : "FAIL"} ${tf.key} ${r.id} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% n=${m.tradeCount}`,
      );
    }
  }

  const outDir =
    "/cursor/stores/bc-b99bd4a7-78ba-47d8-af65-455fa72ffa8c/internal/yt-backtests";
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/pass59-verify-actives.json`;
  const summary = {
    meta: { floors, asOf: new Date().toISOString(), provider: "yahoo" },
    keeps: rows.filter((r) => r.passed),
    drops: rows.filter((r) => !r.passed),
  };
  writeFileSync(path, JSON.stringify(summary, null, 2));
  console.log(
    JSON.stringify(
      {
        out: path,
        keepCount: summary.keeps.length,
        dropCount: summary.drops.length,
        keeps: summary.keeps,
        drops: summary.drops,
      },
      null,
      2,
    ),
  );
  if (summary.drops.length > 0) process.exitCode = 2;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
