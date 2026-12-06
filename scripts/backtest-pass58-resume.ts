/**
 * Pass58 resume: short-TF + HOLD candidate sweep after learning idle.
 * Floors: trades≥4, MDD≤25%, WR≥50%, totalReturn>0 (prefer n≥20).
 * Prefers Twelve Data when probe OK; else Yahoo fallback.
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
import {
  fetchTwelveDataOhlcv,
  isTwelveDataConfigured,
} from "../src/lib/providers/twelve-data";
import type { OhlcvBar } from "../src/lib/types";

type Cand = {
  note: string;
  source: string;
  ruleId: RuleId;
  params: RuleParams[RuleId];
  slow?: boolean;
};

const CANDIDATES: Cand[] = [
  // —— desk / pack baselines ——
  {
    note: "desk RSI14 30/70",
    source: "desk",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 30, overbought: 70 },
  },
  {
    note: "desk BB20×2.5",
    source: "desk",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2.5 },
  },
  {
    note: "desk FB LB12",
    source: "desk",
    ruleId: "false_break",
    params: { lookback: 12 },
  },
  {
    note: "pack BB×1",
    source: "pack",
    ruleId: "bb_touch",
    params: { period: 20, mult: 1 },
  },
  {
    note: "pack BB×1.5",
    source: "pack",
    ruleId: "bb_touch",
    params: { period: 20, mult: 1.5 },
  },
  {
    note: "pack FB LB50",
    source: "pack",
    ruleId: "false_break",
    params: { lookback: 50 },
  },
  {
    note: "pack FB LB30",
    source: "pack",
    ruleId: "false_break",
    params: { lookback: 30 },
  },
  {
    note: "pack consol 6/1.2",
    source: "pack",
    ruleId: "consol_break",
    params: { window: 6, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "HOLD consol 10/1.5",
    source: "pack",
    ruleId: "consol_break",
    params: { window: 10, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "HOLD consol 8/1.5",
    source: "pack",
    ruleId: "consol_break",
    params: { window: 8, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  {
    note: "HOLD FB LB20",
    source: "pack",
    ruleId: "false_break",
    params: { lookback: 20 },
  },
  {
    note: "HOLD squeeze LB20",
    source: "pack",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 20 },
  },
  // —— web extracts ——
  {
    note: "web EMA9/21 scalp (ForexGeek)",
    source: "web",
    ruleId: "ema_cross",
    params: { fast: 9, slow: 21 },
  },
  {
    note: "web BB20×2 (FXGlory/IG textbook)",
    source: "web",
    ruleId: "bb_touch",
    params: { period: 20, mult: 2 },
  },
  {
    note: "web MA20 bounce + MA50 filter (daytrading USDJPY)",
    source: "web",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "sma", trendPeriod: 50 },
  },
  {
    note: "web MA50/200 cross (long swing)",
    source: "web",
    ruleId: "ma_cross",
    params: { fast: 50, slow: 200 },
  },
  {
    note: "web RSI14 25/75 mid-band",
    source: "web",
    ruleId: "rsi_reversal",
    params: { period: 14, oversold: 25, overbought: 75 },
  },
  {
    note: "web RSI10 30/70 (Connors-ish)",
    source: "web",
    ruleId: "rsi_reversal",
    params: { period: 10, oversold: 30, overbought: 70 },
  },
  {
    note: "BabyPips S/R break ≈ swing LB20",
    source: "web",
    ruleId: "swing_break",
    params: { lookback: 20 },
  },
  {
    note: "BabyPips S/R retest ≈ FB LB16",
    source: "web",
    ruleId: "false_break",
    params: { lookback: 16 },
  },
  {
    note: "Asian range BO ≈ consol 12/1.2",
    source: "web",
    ruleId: "consol_break",
    params: { window: 12, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "Asian range BO ≈ consol 16/1.5",
    source: "web",
    ruleId: "consol_break",
    params: { window: 16, maxRangeAtr: 1.5, atrPeriod: 14 },
  },
  // —— YT soft leftovers → param grid ——
  {
    note: "YT Kuroyuki RSI9 20/80",
    source: "youtube",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 20, overbought: 80 },
  },
  {
    note: "YT Kuroyuki RSI9 30/70",
    source: "youtube",
    ruleId: "rsi_reversal",
    params: { period: 9, oversold: 30, overbought: 70 },
  },
  {
    note: "YT range fade BB×3",
    source: "youtube",
    ruleId: "bb_touch",
    params: { period: 20, mult: 3 },
  },
  {
    note: "YT wick reject FB LB8",
    source: "youtube",
    ruleId: "false_break",
    params: { lookback: 8 },
  },
  {
    note: "YT wick reject FB LB10",
    source: "youtube",
    ruleId: "false_break",
    params: { lookback: 10 },
  },
  {
    note: "YT wick reject FB LB24",
    source: "youtube",
    ruleId: "false_break",
    params: { lookback: 24 },
  },
  {
    note: "YT triangle/wedge ≈ consol 5/1.0",
    source: "youtube",
    ruleId: "consol_break",
    params: { window: 5, maxRangeAtr: 1.0, atrPeriod: 14 },
  },
  {
    note: "YT triangle/wedge ≈ consol 7/1.2",
    source: "youtube",
    ruleId: "consol_break",
    params: { window: 7, maxRangeAtr: 1.2, atrPeriod: 14 },
  },
  {
    note: "YT squeeze LB8",
    source: "youtube",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 8 },
  },
  {
    note: "YT squeeze LB12",
    source: "youtube",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 12 },
  },
  {
    note: "YT squeeze LB16",
    source: "youtube",
    ruleId: "bb_squeeze_break",
    params: { period: 20, mult: 2, lookback: 16 },
  },
  {
    note: "YT Rayner IB+SMA10",
    source: "youtube",
    ruleId: "inside_bar_break",
    params: { maPeriod: 10, maKind: "sma" },
  },
  {
    note: "YT Rayner IB+SMA21",
    source: "youtube",
    ruleId: "inside_bar_break",
    params: { maPeriod: 21, maKind: "sma" },
  },
  {
    note: "YT FXism MA5/12",
    source: "youtube",
    ruleId: "ma_cross",
    params: { fast: 5, slow: 12 },
  },
  {
    note: "YT FXism MA10/20",
    source: "youtube",
    ruleId: "ma_cross",
    params: { fast: 10, slow: 20 },
  },
  {
    note: "YT 迷晴れ 20SMA rendezvous",
    source: "youtube",
    ruleId: "ma_bounce",
    params: { period: 20, kind: "sma" },
  },
  {
    note: "YT Donchian swing LB55",
    source: "youtube",
    ruleId: "swing_break",
    params: { lookback: 55 },
  },
  {
    note: "YT Donchian swing LB100",
    source: "youtube",
    ruleId: "swing_break",
    params: { lookback: 100 },
  },
  {
    note: "YT FB+SMA50 filter LB12",
    source: "youtube",
    ruleId: "false_break",
    params: { lookback: 12, trendPeriod: 50, trendKind: "sma" },
  },
];

type TfSpec = {
  key: string;
  range: string;
  interval: string;
  note: string;
};

function yahooSpecs(): TfSpec[] {
  return [
    { key: "1m", range: "7d", interval: "1m", note: "Yahoo 1m ~7d" },
    { key: "5m", range: "60d", interval: "5m", note: "Yahoo 5m 60d" },
    { key: "15m", range: "60d", interval: "15m", note: "Yahoo 15m 60d" },
    { key: "30m", range: "60d", interval: "30m", note: "Yahoo 30m 60d" },
    { key: "1h", range: "1y", interval: "1h", note: "Yahoo 1h 1y" },
  ];
}

async function resolveProvider(): Promise<{
  useTwelve: boolean;
  note: string;
}> {
  if (!isTwelveDataConfigured()) {
    return { useTwelve: false, note: "TWELVE_DATA_API_KEY unset → Yahoo" };
  }
  try {
    const probe = await fetchTwelveDataOhlcv("1d", "1h");
    if (probe && probe.bars.length >= 40) {
      return { useTwelve: true, note: "Twelve Data probe OK" };
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      useTwelve: false,
      note: `Twelve Data probe failed (${msg}) → Yahoo`,
    };
  }
  return { useTwelve: false, note: "Twelve Data probe empty → Yahoo" };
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
  const { useTwelve, note } = await resolveProvider();
  console.error(note);
  // Prefer Yahoo windows this pass even if Twelve later works — probe already
  // decides; if Twelve OK we'd still use fetchUsdJpyOhlcv which prefers TD.
  const specs = yahooSpecs();
  const floors = DEFAULT_SCORE_FLOORS;
  const barsByTf: Record<string, OhlcvBar[]> = {};
  const datasets: Record<string, unknown> = {};

  for (const tf of specs) {
    const ohlcv = await fetchUsdJpyOhlcv(tf.range, tf.interval);
    barsByTf[tf.key] = ohlcv.bars;
    datasets[tf.key] = {
      bars: ohlcv.bars.length,
      source: ohlcv.source,
      note: tf.note,
    };
    console.error(`loaded ${tf.key}: ${ohlcv.bars.length} src=${ohlcv.source}`);
  }

  // Active pack recheck
  const actives: Array<Record<string, unknown>> = [];
  for (const [tf, set] of Object.entries(RULE_SETS_BY_INTERVAL)) {
    if (tf === "60m" || tf === "4h" || tf === "1d" || !barsByTf[tf]) continue;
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
    }
  }

  // Candidate sweep
  const results: Array<Record<string, unknown>> = [];
  for (const tf of specs) {
    const bars = barsByTf[tf.key];
    for (const c of CANDIDATES) {
      if (c.slow && tf.key === "1m") continue;
      const t0 = Date.now();
      const m = backtestRule(bars, c.ruleId, c.params as never);
      const { passed, failReasons } = checkFloors(m, floors);
      const row = {
        tf: tf.key,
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
        alreadyOn: alreadyEnabled(tf.key, c.ruleId, c.params),
        failReasons,
        ms: Date.now() - t0,
      };
      results.push(row);
      if (passed) {
        console.error(
          `PASS ${tf.key} ${c.note} wr=${(m.winRate * 100).toFixed(1)}% ret=${(m.totalReturn * 100).toFixed(2)}% n=${m.tradeCount}${row.alreadyOn ? " [ON]" : ""}`,
        );
      }
    }
  }

  const newKeepers = results
    .filter((r) => r.passed && !r.alreadyOn)
    .sort(
      (a, b) =>
        Number(b.score) - Number(a.score) || Number(b.ret) - Number(a.ret),
    );

  // Promote suggestions: new keepers on short TFs with preferN, or n≥4 if no preferN rival already covers same rule family
  const promoteHints: Array<Record<string, unknown>> = [];
  for (const tf of ["1m", "5m", "15m", "30m"]) {
    const tfKeepers = newKeepers.filter((r) => r.tf === tf);
    const prefer = tfKeepers.filter((r) => r.preferN);
    const pool = prefer.length > 0 ? prefer : tfKeepers;
    // Cap: top 3 by score not already represented by same ruleId on that TF
    const seen = new Set<string>();
    for (const r of pool) {
      const key = String(r.ruleId);
      if (seen.has(key)) continue;
      // Skip if same ruleId already enabled on TF (any params) AND this doesn't clearly beat active of same family
      const activeSame = actives.filter(
        (a) => a.tf === tf && a.ruleId === r.ruleId && a.passed,
      ) as Array<{ score: number; ret: number; n: number }>;
      if (activeSame.length > 0) {
        const best = activeSame.reduce((x, y) =>
          y.score > x.score ? y : x,
        );
        if (Number(r.score) <= best.score + 0.02) continue;
      }
      seen.add(key);
      promoteHints.push(r);
      if (seen.size >= 3) break;
    }
  }

  const stamp = new Date()
    .toISOString()
    .slice(0, 16)
    .replace(/[-:T]/g, "");
  const outDir =
    "/cursor/stores/bc-b99bd4a7-78ba-47d8-af65-455fa72ffa8c/internal/yt-backtests";
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/pass58-resume-${stamp}.json`;
  const summary = {
    meta: {
      pass: 58,
      floors,
      preferredMinTrades: PREFERRED_MIN_TRADES,
      provider: useTwelve ? "twelve_data" : "yahoo",
      providerNote: note,
      asOf: new Date().toISOString(),
      datasets,
      deskDefaults: DEFAULT_RULE_SET.rules
        .filter((r) => r.enabled)
        .map((r) => ({ id: r.id, params: r.params })),
    },
    activeKeeps: actives.filter((a) => a.passed),
    activeDrops: actives.filter((a) => !a.passed),
    newKeepers,
    promoteHints,
    passedCount: results.filter((r) => r.passed).length,
    allCount: results.length,
  };
  writeFileSync(path, JSON.stringify({ ...summary, all: results }, null, 2));

  console.log(
    JSON.stringify(
      {
        out: path,
        provider: summary.meta.provider,
        providerNote: note,
        activeKeeps: summary.activeKeeps.length,
        activeDrops: summary.activeDrops.length,
        newKeepers: newKeepers.length,
        promoteHints: promoteHints.map((r) => ({
          tf: r.tf,
          note: r.note,
          wr: r.wr,
          ret: r.ret,
          n: r.n,
          score: r.score,
          preferN: r.preferN,
          ruleId: r.ruleId,
          params: r.params,
        })),
        activeDropsDetail: summary.activeDrops,
        topNewKeepers: newKeepers.slice(0, 20).map((r) => ({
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
