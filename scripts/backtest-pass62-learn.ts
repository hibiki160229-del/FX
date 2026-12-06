/**
 * Pass62: Investopedia S/R breakout / failed-break / retest + IG leftovers.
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
  // Investopedia breakout ≈ swing close beyond N-bar S/R
  {
    note: "Inv swing BO LB10",
    source: "web:Investopedia",
    ruleId: "swing_break",
    params: { lookback: 10 },
  },
  {
    note: "Inv swing BO LB15",
    source: "web:Investopedia",
    ruleId: "swing_break",
    params: { lookback: 15 },
  },
  {
    note: "Inv swing BO LB25",
    source: "web:Investopedia",
    ruleId: "swing_break",
    params: { lookback: 25 },
  },
  {
    note: "Inv swing BO LB48",
    source: "web:Investopedia",
    ruleId: "swing_break",
    params: { lookback: 48 },
  },
  {
    note: "Inv swing BO LB20 + SMA50 filter",
    source: "web:Investopedia",
    ruleId: "swing_break",
    params: { lookback: 20, trendPeriod: 50, trendKind: "sma" },
  },
  // Failed break / false breakout
  {
    note: "Inv failed-break FB LB9",
    source: "web:Investopedia",
    ruleId: "false_break",
    params: { lookback: 9 },
  },
  {
    note: "Inv failed-break FB LB11",
    source: "web:Investopedia",
    ruleId: "false_break",
    params: { lookback: 11 },
  },
  {
    note: "Inv failed-break FB LB13",
    source: "web:Investopedia",
    ruleId: "false_break",
    params: { lookback: 13 },
  },
  {
    note: "Inv failed-break FB LB22",
    source: "web:Investopedia",
    ruleId: "false_break",
    params: { lookback: 22 },
  },
  {
    note: "Inv failed-break FB LB28",
    source: "web:Investopedia",
    ruleId: "false_break",
    params: { lookback: 28 },
  },
  {
    note: "Inv FB LB12 + SMA200 trend",
    source: "web:Investopedia",
    ruleId: "false_break",
    params: { lookback: 12, trendPeriod: 200, trendKind: "sma" },
  },
  // Range then breakout
  {
    note: "Inv consol range BO 6/1.0",
    source: "web:Investopedia",
    ruleId: "consol_break",
    params: { window: 6, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  {
    note: "Inv consol range BO 9/1.5",
    source: "web:Investopedia",
    ruleId: "consol_break",
    params: { window: 9, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "Inv consol range BO 15/1.2",
    source: "web:Investopedia",
    ruleId: "consol_break",
    params: { window: 15, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  // Inside bar as compression before BO
  {
    note: "Inv IB+SMA20",
    source: "web:Investopedia",
    ruleId: "inside_bar_break",
    params: { maPeriod: 20, maKind: "sma" },
  },
  {
    note: "Inv IB+EMA21",
    source: "web:Investopedia",
    ruleId: "inside_bar_break",
    params: { maPeriod: 21, maKind: "ema" },
  },
  // IG / textbook oscillators not freshly promoted
  {
    note: "IG RSI14 35/65 mid",
    source: "web:IG",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 35, overbought: 65 },
  },
  {
    note: "IG RSI21 30/70 slow",
    source: "web:IG",
    ruleId: "rsi_reversal",
    params: { period: 21, oversold: 30, overbought: 70 },
  },
  {
    note: "IG MACD 8/17/9 fast",
    source: "web:IG",
    ruleId: "macd_hist_flip",
    params: { fast: 8, slow: 17, signal: 9 },
  },
  {
    note: "IG BB20×2.2",
    source: "web:IG",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2.2 },
  },
  {
    note: "IG EMA9/26",
    source: "web:IG",
    ruleId: "ema_cross",
    params: { fast: 9, slow: 26 },
  },
  // YT leftovers
  {
    note: "Rayner squeeze LB18",
    source: "youtube",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 18 },
  },
  {
    note: "FXism MA8/21",
    source: "youtube",
    ruleId: "ma_cross",
    params: { fast: 8, slow: 21 },
  },
  {
    note: "オリー BB×1.8",
    source: "youtube",
    ruleId: "bb_touch",
    params: { period: 20, mult: 1.8 },
  },
  {
    note: "クロユキ RSI6 20/80",
    source: "youtube",
    ruleId: "rsi_reversal",
    params: { period: 6, oversold: 20, overbought: 80 },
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
  const path = `${outDir}/pass62-learn.json`;
  writeFileSync(
    path,
    JSON.stringify(
      {
        meta: {
          pass: 62,
          floors,
          preferredMinTrades: PREFERRED_MIN_TRADES,
          provider: "yahoo",
          asOf: new Date().toISOString(),
          datasets,
          sources: ["Investopedia S/R breakout/failed-break", "IG", "YT"],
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
