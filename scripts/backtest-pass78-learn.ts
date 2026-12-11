/**
 * Pass78: RSI9 champion fine + consol denser + double W/M hunt + P77 leftovers.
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
  // Fine around Pass77 champions (5m 26/77, 1h 25/79)
  {
    note: "RSI9 26/77",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 26, overbought: 77 },
  },
  {
    note: "RSI9 27/77",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 27, overbought: 77 },
  },
  {
    note: "RSI9 26/76",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 26, overbought: 76 },
  },
  {
    note: "RSI9 25/77",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 77 },
  },
  {
    note: "RSI9 27/76",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 27, overbought: 76 },
  },
  {
    note: "RSI9 25/79",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 79 },
  },
  {
    note: "RSI9 24/79",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 24, overbought: 79 },
  },
  {
    note: "RSI9 26/79",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 26, overbought: 79 },
  },
  {
    note: "RSI9 25/80",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 25, overbought: 80 },
  },
  {
    note: "RSI9 24/80",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 24, overbought: 80 },
  },
  {
    note: "RSI10 26/77",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 10, oversold: 26, overbought: 77 },
  },
  {
    note: "RSI8 26/77",
    source: "web:RSI9-champ",
    ruleId: "rsi_reversal",
    params: { period: 8, oversold: 26, overbought: 77 },
  },
  // Consol denser (enable on non-1m TFs)
  {
    note: "Consol 7/1.2",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 7, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "Consol 8/1.5",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 8, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "Consol 9/1.2",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 9, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "Consol 10/1.5",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 10, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "Consol 12/1.8",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 12, maxRangeAtr: 1.8, atrPeriod: 14 },
  },
  {
    note: "Consol 6/1.0",
    source: "web:consol",
    ruleId: "consol_break",
    params: { window: 6, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  // Double bottom / top enable hunt
  {
    note: "W 40/3-20/1%",
    source: "web:double",
    ruleId: "double_bottom_break",
    params: {
      lookback: 40,
      minSeparation: 3,
      maxSeparation: 20,
      troughTolerancePct: 0.01,
      necklineBufferAtr: 0.1,
      atrPeriod: 14,
    },
  },
  {
    note: "W 60/5-30/0.5%",
    source: "web:double",
    ruleId: "double_bottom_break",
    params: {
      lookback: 60,
      minSeparation: 5,
      maxSeparation: 30,
      troughTolerancePct: 0.005,
      necklineBufferAtr: 0.15,
      atrPeriod: 14,
    },
  },
  {
    note: "W 80/8-40/1%",
    source: "web:double",
    ruleId: "double_bottom_break",
    params: {
      lookback: 80,
      minSeparation: 8,
      maxSeparation: 40,
      troughTolerancePct: 0.01,
      necklineBufferAtr: 0.2,
      atrPeriod: 14,
    },
  },
  {
    note: "M 40/3-20/1%",
    source: "web:double",
    ruleId: "double_top_break",
    params: {
      lookback: 40,
      minSeparation: 3,
      maxSeparation: 20,
      peakTolerancePct: 0.01,
      necklineBufferAtr: 0.1,
      atrPeriod: 14,
    },
  },
  {
    note: "M 60/5-30/0.5%",
    source: "web:double",
    ruleId: "double_top_break",
    params: {
      lookback: 60,
      minSeparation: 5,
      maxSeparation: 30,
      peakTolerancePct: 0.005,
      necklineBufferAtr: 0.15,
      atrPeriod: 14,
    },
  },
  // FB micro near live packs
  {
    note: "FB LB48",
    source: "web:FB-micro",
    ruleId: "false_break",
    params: { lookback: 48 },
  },
  {
    note: "FB LB49",
    source: "web:FB-micro",
    ruleId: "false_break",
    params: { lookback: 49 },
  },
  {
    note: "FB LB51",
    source: "web:FB-micro",
    ruleId: "false_break",
    params: { lookback: 51 },
  },
  {
    note: "FB LB23",
    source: "web:FB-micro",
    ruleId: "false_break",
    params: { lookback: 23 },
  },
  {
    note: "FB LB25",
    source: "web:FB-micro",
    ruleId: "false_break",
    params: { lookback: 25 },
  },
  // Pass77 leftovers
  {
    note: "P77 RSI9 26/78",
    source: "web:RSI9-fine",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 26, overbought: 78 },
  },
  {
    note: "P77 RSI8 20/80",
    source: "web:RSI-short",
    ruleId: "rsi_reversal",
    params: { period: 8, oversold: 20, overbought: 80 },
  },
  {
    note: "P77 Squeeze 20×2",
    source: "web:squeeze",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 20 },
  },
  {
    note: "P77 Swing LB20",
    source: "web:swing-hunt",
    ruleId: "swing_break",
    params: { lookback: 20 },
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
  const path = `${outDir}/pass78-learn.json`;
  writeFileSync(
    path,
    JSON.stringify(
      {
        meta: {
          pass: 78,
          floors,
          preferredMinTrades: PREFERRED_MIN_TRADES,
          provider: "yahoo",
          asOf: new Date().toISOString(),
          datasets,
          sources: [
            "RSI9 champion fine",
            "consol denser",
            "double W/M hunt",
            "FB micro",
            "Pass77 leftovers",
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
