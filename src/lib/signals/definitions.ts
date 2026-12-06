/**
 * Serializable rule definitions.
 * A later optimizer / learner can swap `params` or promote new rule ids
 * without touching the chart or paper broker.
 */

export type RuleId =
  | "ma_cross"
  | "ema_cross"
  | "rsi_reversal"
  | "macd_hist_flip"
  | "bb_touch"
  | "ma_bounce"
  | "swing_break"
  | "consol_break"
  | "inside_bar_break"
  | "bb_squeeze_break"
  | "false_break"
  | "double_bottom_break"
  | "double_top_break";

export type RuleParams = {
  ma_cross: { fast: number; slow: number };
  ema_cross: { fast: number; slow: number };
  rsi_reversal: { period: number; oversold: number; overbought: number };
  macd_hist_flip: { fast: number; slow: number; signal: number };
  /**
   * Touch/close beyond BB band. Optional `trendPeriod` (Rayner BB stretch /
   * Connors-style: only long below lower band when price above slow SMA).
   */
  bb_touch: { period: number; mult: number; trendPeriod?: number };
  /**
   * Pullback-to-MA bounce (Rayner / クロユキ / 迷晴れ / 及川).
   * Optional `trendPeriod` filters with a slower MA (price on trend side + slope).
   */
  ma_bounce: {
    period: number;
    kind: "sma" | "ema";
    trendPeriod?: number;
  };
  /**
   * Structure: close breaks N-bar swing high/low (押し安値/戻り高値近似).
   * Optional slow MA slope filter (クロユキ 200SMA 目線).
   */
  swing_break: {
    lookback: number;
    trendPeriod?: number;
    trendKind?: "sma" | "ema";
  };
  /**
   * Structure: tight consolidation then body breakout (クロユキ 停滞→抜け).
   * `window` bars' high-low range must be ≤ `maxRangeAtr` × ATR before break.
   */
  consol_break: {
    window: number;
    maxRangeAtr: number;
    atrPeriod: number;
  };
  /**
   * Rayner inside-bar: bar[-1] contained in mother bar[-2], then close breaks
   * mother high/low. Optional fast MA filter (price respecting SMA10 in trend).
   */
  inside_bar_break: {
    maPeriod?: number;
    maKind?: "sma" | "ema";
  };
  /**
   * Rayner Bollinger squeeze → breakout: prior bar BB width is lookback minimum,
   * then close breaks the squeeze-window high/low.
   */
  bb_squeeze_break: {
    period: number;
    mult: number;
    lookback: number;
  };
  /**
   * Rayner false break / trapped traders: pierce prior swing high/low then
   * close back inside (rejection reclaim). Optional slow MA trend filter.
   */
  false_break: {
    lookback: number;
    trendPeriod?: number;
    trendKind?: "sma" | "ema";
  };
  /**
   * Double bottom (W) + neckline breakout.
   * Detect two nearby local lows in the recent window and trigger long when
   * close breaks above the neckline (high between the two lows).
   */
  double_bottom_break: {
    lookback: number;
    minSeparation: number;
    maxSeparation: number;
    troughTolerancePct: number;
    necklineBufferAtr: number;
    atrPeriod: number;
  };
  /**
   * Double top (M) + neckline breakdown.
   * Detect two nearby local highs in the recent window and trigger short when
   * close breaks below the neckline (low between the two highs).
   */
  double_top_break: {
    lookback: number;
    minSeparation: number;
    maxSeparation: number;
    peakTolerancePct: number;
    necklineBufferAtr: number;
    atrPeriod: number;
  };
};

export type RuleDefinition<K extends RuleId = RuleId> = {
  id: K;
  /** Human label (JA) — UI only; logic keys off `id`. */
  labelJa: string;
  enabled: boolean;
  params: RuleParams[K];
};

export type SignalRuleSet = {
  version: 1;
  pair: "USD/JPY";
  rules: RuleDefinition[];
};

/**
 * Live H1 desk defaults after high-WR + positive-return prune (pass13/58).
 * Keep only: WR≥50% AND totalReturn>0 (trades≥4, MDD≤25%). Prefer n≥20.
 * BT window H1=1y (Twelve Data or Yahoo). Desk keeps: BB×2.5, FB12, RSI14 30/70 (web/IG).
 * DROPPED: RSI2, swing100, consol8, ma_cross/inside/squeeze, double_bottom/top (Pass58 n<4).
 */
export const DEFAULT_RULE_SET: SignalRuleSet = {
  version: 1,
  pair: "USD/JPY",
  rules: [
    {
      id: "ma_cross",
      labelJa: "MAクロス",
      enabled: false,
      params: { fast: 5, slow: 12 },
    },
    {
      id: "ema_cross",
      labelJa: "EMAクロス",
      enabled: false,
      params: { fast: 12, slow: 26 },
    },
    {
      id: "rsi_reversal",
      labelJa: "RSI反転",
      // Web/IG textbook RSI14 30/70: H1 1y wr67.7% ret+0.54% n=31 (RSI2 was loss)
      enabled: true,
      params: { period: 14, oversold: 30, overbought: 70 },
    },
    {
      id: "macd_hist_flip",
      labelJa: "MACDヒストグラム転換",
      enabled: false,
      params: { fast: 12, slow: 26, signal: 9 },
    },
    {
      id: "bb_touch",
      labelJa: "ボリンジャー接触",
      enabled: true,
      params: { period: 20, mult: 2.5 },
    },
    {
      id: "ma_bounce",
      labelJa: "MA押し目バウンス",
      enabled: false,
      params: { period: 50, kind: "ema", trendPeriod: 200 },
    },
    {
      id: "swing_break",
      labelJa: "スイングブレイク",
      enabled: false,
      params: { lookback: 100 },
    },
    {
      id: "consol_break",
      labelJa: "停滞ブレイク",
      enabled: false,
      params: { window: 8, maxRangeAtr: 1.5, atrPeriod: 14 },
    },
    {
      id: "inside_bar_break",
      labelJa: "インサイドバーブレイク",
      enabled: false,
      params: { maPeriod: 21, maKind: "sma" },
    },
    {
      id: "bb_squeeze_break",
      labelJa: "BBスクイーズブレイク",
      enabled: false,
      params: { period: 20, mult: 2, lookback: 8 },
    },
    {
      id: "false_break",
      labelJa: "フェイクブレイク反転",
      enabled: true,
      params: { lookback: 12 },
    },
    {
      id: "double_bottom_break",
      labelJa: "ダブルボトム上抜け",
      // Pass58 H1 Yahoo 1y: n=1 < floor → OFF (keep encoded for search)
      enabled: false,
      params: {
        lookback: 48,
        minSeparation: 6,
        maxSeparation: 36,
        troughTolerancePct: 0.0018,
        necklineBufferAtr: 0.08,
        atrPeriod: 14,
      },
    },
    {
      id: "double_top_break",
      labelJa: "ダブルトップ下抜け",
      // Pass58 H1 Yahoo 1y: n=1 + loss → OFF
      enabled: false,
      params: {
        lookback: 48,
        minSeparation: 6,
        maxSeparation: 36,
        peakTolerancePct: 0.0018,
        necklineBufferAtr: 0.08,
        atrPeriod: 14,
      },
    },
  ],
};

function overlayRuleSet(
  base: SignalRuleSet,
  patches: Partial<
    Record<
      RuleId,
      { enabled?: boolean; params?: RuleParams[RuleId] }
    >
  >,
): SignalRuleSet {
  return {
    version: 1,
    pair: "USD/JPY",
    rules: base.rules.map((r) => {
      const p = patches[r.id];
      if (!p) return { ...r, params: { ...r.params } as never };
      return {
        ...r,
        enabled: p.enabled ?? r.enabled,
        params: (p.params ?? r.params) as never,
      };
    }),
  };
}

/**
 * Per-interval packs — floors unchanged (WR≥50%, ret>0, n≥4, MDD≤25%; prefer n≥20).
 * H1 desk stays DEFAULT_RULE_SET. Short TFs run desk core where floors pass,
 * plus TF-scoped HOLD extras (consol / alt FB / squeeze) — not H1 desk replace.
 * BT: Yahoo Pass67 2026-12-06 (W/M double + inside-bar + MACD + Pass66 leftovers).
 */
export const RULE_SETS_BY_INTERVAL: Record<string, SignalRuleSet> = {
  "1h": overlayRuleSet(DEFAULT_RULE_SET, {
    // Pass64: Formiq BB30×2.5 ret-beats gaitame BB21×2.5
    bb_touch: { enabled: true, params: { period: 30, mult: 2.5 } },
    // Pass62: IG RSI14 35/65 mid score-beats desk RSI14 30/70
    rsi_reversal: {
      enabled: true,
      params: { period: 14, oversold: 35, overbought: 65 },
    },
  }),
  "60m": overlayRuleSet(DEFAULT_RULE_SET, {
    bb_touch: { enabled: true, params: { period: 30, mult: 2.5 } },
    rsi_reversal: {
      enabled: true,
      params: { period: 14, oversold: 35, overbought: 65 },
    },
  }),
  // 1m: RSI7 + BB×1 + consol 9/1.5 + FB13 (Pass63); IG RSI14 mid rejected (ret WEAK)
  "1m": overlayRuleSet(DEFAULT_RULE_SET, {
    rsi_reversal: {
      enabled: true,
      params: { period: 7, oversold: 30, overbought: 70 },
    },
    bb_touch: { enabled: true, params: { period: 20, mult: 1 } },
    false_break: { enabled: true, params: { lookback: 13 } },
    consol_break: {
      enabled: true,
      params: { window: 9, maxRangeAtr: 1.5, atrPeriod: 14 },
    },
    bb_squeeze_break: {
      enabled: false,
      params: { period: 20, mult: 2, lookback: 20 },
    },
    double_bottom_break: { enabled: false },
    double_top_break: { enabled: false },
  }),
  // 5m: RSI8 25/75 (Pass61 クロユキ/GO) + gaitame BB21×2 + FB50
  "5m": overlayRuleSet(DEFAULT_RULE_SET, {
    rsi_reversal: {
      enabled: true,
      params: { period: 8, oversold: 25, overbought: 75 },
    },
    bb_touch: { enabled: true, params: { period: 21, mult: 2 } },
    false_break: { enabled: true, params: { lookback: 50 } },
    consol_break: {
      enabled: false,
      params: { window: 6, maxRangeAtr: 1.2, atrPeriod: 14 },
    },
    bb_squeeze_break: { enabled: false },
    double_bottom_break: { enabled: false },
    double_top_break: { enabled: false },
  }),
  // 15m: RSI10 30/70 + BB×1 + FB52 (Pass66 Ichimoku; score/ret beat FB40)
  "15m": overlayRuleSet(DEFAULT_RULE_SET, {
    rsi_reversal: {
      enabled: true,
      params: { period: 10, oversold: 30, overbought: 70 },
    },
    bb_touch: { enabled: true, params: { period: 20, mult: 1 } },
    false_break: { enabled: true, params: { lookback: 52 } },
    consol_break: {
      enabled: false,
      params: { window: 10, maxRangeAtr: 1.5, atrPeriod: 14 },
    },
    bb_squeeze_break: { enabled: false },
    swing_break: { enabled: false },
    inside_bar_break: { enabled: false },
    ma_cross: { enabled: false },
    double_bottom_break: { enabled: false },
    double_top_break: { enabled: false },
  }),
  // 30m: BB×2.5 + FB24 + RSI14 40/60 (beats weak RSI9)
  "30m": overlayRuleSet(DEFAULT_RULE_SET, {
    rsi_reversal: {
      enabled: true,
      params: { period: 14, oversold: 40, overbought: 60 },
    },
    bb_touch: { enabled: true, params: { period: 20, mult: 2.5 } },
    false_break: { enabled: true, params: { lookback: 24 } },
    consol_break: {
      enabled: false,
      params: { window: 8, maxRangeAtr: 1.5, atrPeriod: 14 },
    },
    bb_squeeze_break: {
      enabled: false,
      params: { period: 20, mult: 2, lookback: 20 },
    },
    swing_break: { enabled: false },
    inside_bar_break: { enabled: false },
    ma_cross: { enabled: false },
    double_bottom_break: { enabled: false },
    double_top_break: { enabled: false },
  }),
  // 4h: Formiq BB10×2 + RSI14 40/60 (Pass64) + FB LB32 (Pass65 ret-beats LB20)
  "4h": overlayRuleSet(DEFAULT_RULE_SET, {
    bb_touch: { enabled: true, params: { period: 10, mult: 2 } },
    false_break: { enabled: true, params: { lookback: 32 } },
    swing_break: { enabled: false },
    inside_bar_break: { enabled: false },
    rsi_reversal: {
      enabled: true,
      params: { period: 14, oversold: 40, overbought: 60 },
    },
    ma_cross: { enabled: false },
    consol_break: { enabled: false },
    bb_squeeze_break: { enabled: false },
    double_bottom_break: { enabled: false },
    double_top_break: { enabled: false },
  }),
  // 1d: 1y — BB×1 only (FB14 was loss under return floor)
  "1d": overlayRuleSet(DEFAULT_RULE_SET, {
    bb_touch: { enabled: true, params: { period: 20, mult: 1 } },
    false_break: { enabled: false, params: { lookback: 14 } },
    swing_break: { enabled: false },
    inside_bar_break: { enabled: false },
    rsi_reversal: { enabled: false },
    ma_cross: { enabled: false },
    consol_break: { enabled: false },
    bb_squeeze_break: { enabled: false },
    double_bottom_break: { enabled: false },
    double_top_break: { enabled: false },
  }),
};

/** Resolve rule pack for a Yahoo/OANDA interval string. */
export function getRuleSetForInterval(interval: string): SignalRuleSet {
  const key = interval === "60m" ? "1h" : interval;
  return RULE_SETS_BY_INTERVAL[key] ?? DEFAULT_RULE_SET;
}

export function getRule<K extends RuleId>(
  set: SignalRuleSet,
  id: K,
): RuleDefinition<K> | undefined {
  return set.rules.find((r) => r.id === id) as RuleDefinition<K> | undefined;
}
