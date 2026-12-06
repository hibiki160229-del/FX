/**
 * Verify Pass58 promoted RULE_SETS_BY_INTERVAL actives on Yahoo short TFs.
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

const TFS = [
  { key: "1m", range: "7d", interval: "1m" },
  { key: "5m", range: "60d", interval: "5m" },
  { key: "15m", range: "60d", interval: "15m" },
  { key: "30m", range: "60d", interval: "30m" },
  { key: "1h", range: "1y", interval: "1h" },
] as const;

async function main() {
  const floors = DEFAULT_SCORE_FLOORS;
  const rows: Array<Record<string, unknown>> = [];

  for (const tf of TFS) {
    const ohlcv = await fetchUsdJpyOhlcv(tf.range, tf.interval);
    console.error(`loaded ${tf.key}: ${ohlcv.bars.length} src=${ohlcv.source}`);
    const set = RULE_SETS_BY_INTERVAL[tf.key];
    for (const r of set.rules.filter((x) => x.enabled)) {
      const m = backtestRule(ohlcv.bars, r.id, r.params as never);
      const { passed, failReasons } = checkFloors(m, floors);
      const row = {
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
        source: ohlcv.source,
      };
      rows.push(row);
      console.error(
        `${passed ? "PASS" : "FAIL"} ${tf.key} ${r.id} ${JSON.stringify(r.params)} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% n=${m.tradeCount}`,
      );
    }
  }

  const outDir =
    "/cursor/stores/bc-b99bd4a7-78ba-47d8-af65-455fa72ffa8c/internal/yt-backtests";
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/pass58-verify-actives.json`;
  const summary = {
    meta: {
      floors,
      preferredMinTrades: PREFERRED_MIN_TRADES,
      asOf: new Date().toISOString(),
      provider: "yahoo",
    },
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
