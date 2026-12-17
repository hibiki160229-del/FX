/**
 * Pass79 verify: re-BT adopted RULE_SETS_BY_INTERVAL under hard floors.
 */
import { mkdirSync, writeFileSync } from "fs";
import { fetchUsdJpyOhlcv } from "../src/lib/data/fetch-ohlcv";
import { backtestRule } from "../src/lib/analysis/backtest";
import { checkFloors, compositeScore } from "../src/lib/analysis/score";
import { DEFAULT_SCORE_FLOORS } from "../src/lib/analysis/types";
import {
  DEFAULT_RULE_SET,
  RULE_SETS_BY_INTERVAL,
} from "../src/lib/signals/definitions";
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

async function main() {
  const floors = DEFAULT_SCORE_FLOORS;
  const barsByTf: Record<string, OhlcvBar[]> = {};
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
    barsByTf[tf.key] =
      "agg" in tf && tf.agg ? agg4h(ohlcv.bars) : ohlcv.bars;
  }

  const rows: Array<Record<string, unknown>> = [];
  for (const [tf, set] of Object.entries(RULE_SETS_BY_INTERVAL)) {
    if (tf === "60m" || !barsByTf[tf]) continue;
    for (const r of set.rules.filter((x) => x.enabled)) {
      const m = backtestRule(barsByTf[tf], r.id, r.params as never);
      const { passed, failReasons } = checkFloors(m, floors);
      rows.push({
        tf,
        ruleId: r.id,
        params: r.params,
        wr: Number(m.winRate.toFixed(4)),
        ret: Number(m.totalReturn.toFixed(4)),
        n: m.tradeCount,
        mdd: Number(m.maxDrawdown.toFixed(4)),
        score: Number(compositeScore(m).toFixed(4)),
        passed,
        failReasons,
      });
      console.error(
        `${passed ? "PASS" : "FAIL"} ${tf} ${r.id} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% n=${m.tradeCount} mdd=${(m.maxDrawdown * 100).toFixed(1)}%`,
      );
    }
  }

  // Desk DEFAULT also
  const desk: Array<Record<string, unknown>> = [];
  for (const r of DEFAULT_RULE_SET.rules.filter((x) => x.enabled)) {
    const m = backtestRule(barsByTf["1h"], r.id, r.params as never);
    const { passed, failReasons } = checkFloors(m, floors);
    desk.push({
      ruleId: r.id,
      params: r.params,
      wr: Number(m.winRate.toFixed(4)),
      ret: Number(m.totalReturn.toFixed(4)),
      n: m.tradeCount,
      mdd: Number(m.maxDrawdown.toFixed(4)),
      passed,
      failReasons,
    });
  }

  const outDir =
    "/cursor/stores/bc-b99bd4a7-78ba-47d8-af65-455fa72ffa8c/internal/yt-backtests";
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/pass79-verify-actives.json`;
  const fails = rows.filter((r) => !r.passed);
  writeFileSync(
    path,
    JSON.stringify(
      {
        meta: {
          pass: 79,
          floors,
          asOf: new Date().toISOString(),
          note: "Post-adopt verify of Pass79 17-site pack updates",
        },
        deskH1: desk,
        actives: rows,
        failCount: fails.length,
        fails,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify(
      {
        out: path,
        enabled: rows.length,
        failCount: fails.length,
        fails,
        actives: rows,
      },
      null,
      2,
    ),
  );
  if (fails.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
