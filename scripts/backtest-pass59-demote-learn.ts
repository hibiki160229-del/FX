/**
 * Pass59: re-BT all live actives (incl 4h/1d) → demote floor fails;
 * then short-TF learning sweep for next keepers.
 * Floors: trades≥4, MDD≤25%, WR≥50%, totalReturn>0 (prefer n≥20).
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

const LEARN_CANDIDATES: Cand[] = [
  // TradeLIFE / IG / 外為どっとコム / GO classic textbook
  {
    note: "study RSI12 23/77 (USDJPY paper)",
    source: "web:study",
    ruleId: "rsi_reversal",
    params: { period: 12, oversold: 23, overbought: 77 },
  },
  {
    note: "IG RSI14 20/80 deep",
    source: "web:IG",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 20, overbought: 80 },
  },
  {
    note: "habit MA5/25 cross",
    source: "web:note",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 25 },
  },
  {
    note: "habit MACD 9/21/9 short",
    source: "web:note",
    ruleId: "macd_hist_flip",
    params: { fast: 9, slow: 21, signal: 9 },
  },
  {
    note: "IG RSI14 40/60 shallow",
    source: "web:IG",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 40, overbought: 60 },
  },
  {
    note: "IG MACD 12/26/9 flip",
    source: "web:IG",
    ruleId: "macd_hist_flip",
    params: { fast: 12, slow: 26, signal: 9 },
  },
  {
    note: "IG EMA12/26 cross",
    source: "web:IG",
    ruleId: "ema_cross",
    params: { fast: 12, slow: 26 },
  },
  {
    note: "TradeLIFE BB20×2 mean-rev",
    source: "web:TradeLIFE",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2 },
  },
  {
    note: "TradeLIFE BB20×2.5 stretch",
    source: "web:TradeLIFE",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2.5 },
  },
  {
    note: "外為 MA5/25 daytrade",
    source: "web:gaitame",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 25 },
  },
  {
    note: "外為 MA20/75 mid",
    source: "web:gaitame",
    ruleId: "ma_cross",
    params: { fast: 20, slow: 75 },
  },
  {
    note: "GO 7STEP MA75 bounce",
    source: "web:GO",
    ruleId: "ma_bounce",
    params: { period: 75, kind: "sma" },
  },
  {
    note: "GO 7STEP MA20 bounce +75",
    source: "web:GO",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "sma", trendPeriod: 75 },
  },
  {
    note: "BabyPips Donchian swing20",
    source: "web:BabyPips",
    ruleId: "swing_break",
    params: { lookback: 20 },
  },
  {
    note: "BabyPips FB retest LB20",
    source: "web:BabyPips",
    ruleId: "false_break",
    params: { lookback: 20 },
  },
  {
    note: "Investopedia consol 8/1.0",
    source: "web:Investopedia",
    ruleId: "consol_break",
    params: { window: 8, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  {
    note: "Investopedia consol 14/1.5",
    source: "web:Investopedia",
    ruleId: "consol_break",
    params: { window: 14, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "Rayner squeeze LB10",
    source: "youtube",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 10 },
  },
  {
    note: "Rayner squeeze LB24",
    source: "youtube",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 24 },
  },
  {
    note: "Rayner IB no MA",
    source: "youtube",
    ruleId: "inside_bar_break",
    params: {},
  },
  {
    note: "クロユキ RSI7 30/70",
    source: "youtube",
    ruleId: "rsi_reversal",
    params: { period: 7, oversold: 30, overbought: 70 },
  },
  {
    note: "クロユキ RSI7 20/80",
    source: "youtube",
    ruleId: "rsi_reversal",
    params: { period: 7, oversold: 20, overbought: 80 },
  },
  {
    note: "迷晴れ consol 9/1.2",
    source: "youtube",
    ruleId: "consol_break",
    params: { window: 9, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "FXism MA5/20",
    source: "youtube",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 20 },
  },
  {
    note: "FX王子 FB LB40",
    source: "youtube",
    ruleId: "false_break",
    params: { lookback: 40 },
  },
  {
    note: "オリー BB×1.2",
    source: "youtube",
    ruleId: "bb_touch",
    params: { period: 20, mult: 1.2 },
  },
  {
    note: "トレスタ FB LB6",
    source: "youtube",
    ruleId: "false_break",
    params: { lookback: 6 },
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

function alreadyEnabled(
  tf: string,
  ruleId: string,
  params: unknown,
): boolean {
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

  const specs: Array<{
    key: string;
    range: string;
    interval: string;
    agg?: boolean;
  }> = [
    { key: "1m", range: "7d", interval: "1m" },
    { key: "5m", range: "60d", interval: "5m" },
    { key: "15m", range: "60d", interval: "15m" },
    { key: "30m", range: "60d", interval: "30m" },
    { key: "1h", range: "1y", interval: "1h" },
    { key: "4h", range: "1y", interval: "1h", agg: true },
    { key: "1d", range: "1y", interval: "1d" },
  ];

  for (const tf of specs) {
    const ohlcv = await fetchUsdJpyOhlcv(tf.range, tf.interval);
    const bars = tf.agg ? agg4h(ohlcv.bars) : ohlcv.bars;
    barsByTf[tf.key] = bars;
    datasets[tf.key] = {
      bars: bars.length,
      source: ohlcv.source,
      note: tf.agg ? "4h agg from 1h" : `${tf.interval}_${tf.range}`,
    };
    console.error(`loaded ${tf.key}: ${bars.length} src=${ohlcv.source}`);
  }

  // —— 1) Active re-BT / demote ——
  const actives: Array<Record<string, unknown>> = [];
  for (const [tf, set] of Object.entries(RULE_SETS_BY_INTERVAL)) {
    if (tf === "60m" || !barsByTf[tf]) continue;
    for (const r of set.rules.filter((x) => x.enabled)) {
      const m = backtestRule(barsByTf[tf], r.id, r.params as never);
      const { passed, failReasons } = checkFloors(m, floors);
      actives.push({
        tf,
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
        `${passed ? "KEEP" : "DEMOTE"} ${tf} ${r.id} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% n=${m.tradeCount}`,
      );
    }
  }

  // —— 2) Learning sweep on short TFs ——
  const learnTfs = ["1m", "5m", "15m", "30m", "1h"];
  const learnRows: Array<Record<string, unknown>> = [];
  for (const tf of learnTfs) {
    const bars = barsByTf[tf];
    for (const c of LEARN_CANDIDATES) {
      const m = backtestRule(bars, c.ruleId, c.params as never);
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
        dd: Number(m.maxDrawdown.toFixed(4)),
        score: Number(compositeScore(m).toFixed(4)),
        passed,
        preferN: passed && m.tradeCount >= PREFERRED_MIN_TRADES,
        alreadyOn: alreadyEnabled(tf, c.ruleId, c.params),
        failReasons,
      };
      learnRows.push(row);
      if (passed && !row.alreadyOn) {
        console.error(
          `NEW ${tf} ${c.note} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% n=${m.tradeCount}`,
        );
      }
    }
  }

  const demote = actives.filter((a) => !a.passed);
  const newKeepers = learnRows
    .filter((r) => r.passed && !r.alreadyOn)
    .sort(
      (a, b) =>
        Number(b.score) - Number(a.score) || Number(b.ret) - Number(a.ret),
    );

  // Promote hints: preferN new keepers that beat same-family active on TF
  const promoteHints: Array<Record<string, unknown>> = [];
  for (const tf of ["1m", "5m", "15m", "30m", "1h", "4h", "1d"]) {
    const pool = newKeepers.filter((r) => r.tf === tf && r.preferN);
    const seen = new Set<string>();
    for (const r of pool) {
      const key = String(r.ruleId);
      if (seen.has(key)) continue;
      const activeSame = actives.filter(
        (a) => a.tf === tf && a.ruleId === r.ruleId && a.passed,
      ) as Array<{ score: number }>;
      if (activeSame.length > 0) {
        const best = Math.max(...activeSame.map((a) => a.score));
        if (Number(r.score) < best + 0.03) continue;
      }
      seen.add(key);
      promoteHints.push(r);
      if (seen.size >= 2) break;
    }
  }

  // Also: if a TF has no enabled rule of a strong family that passes, suggest enable
  const outDir =
    "/cursor/stores/bc-b99bd4a7-78ba-47d8-af65-455fa72ffa8c/internal/yt-backtests";
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/pass59-demote-learn.json`;
  const summary = {
    meta: {
      pass: 59,
      floors,
      preferredMinTrades: PREFERRED_MIN_TRADES,
      provider: "yahoo",
      asOf: new Date().toISOString(),
      datasets,
      alwaysOnLearning: true,
      demotePolicy: "disable live rules failing floors on re-BT",
    },
    activeKeeps: actives.filter((a) => a.passed),
    demote,
    newKeepers,
    promoteHints,
  };
  writeFileSync(path, JSON.stringify({ ...summary, learnAll: learnRows }, null, 2));

  console.log(
    JSON.stringify(
      {
        out: path,
        keepCount: summary.activeKeeps.length,
        demoteCount: demote.length,
        demote,
        newKeepersPreferN: newKeepers.filter((r) => r.preferN).length,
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
        topNew: newKeepers.slice(0, 25).map((r) => ({
          tf: r.tf,
          note: r.note,
          wr: r.wr,
          ret: r.ret,
          n: r.n,
          score: r.score,
          preferN: r.preferN,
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
