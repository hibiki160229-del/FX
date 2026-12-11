import type { RuleId, RuleParams } from "@/lib/signals";
import { dedupe, LABELS } from "./seeds";
import type { RuleCandidate } from "./types";

/**
 * First-batch YouTube / companion-blog candidates from the six learning channels.
 * Maps concrete TA (periods, oscillators) onto serializable RuleIds.
 * Discretionary-only methods (pure S/R / Dow without indicators) are omitted here
 * and documented in docs/ta-channel-notes.md as drop-for-encoding.
 */
function yt<K extends RuleId>(
  ruleId: K,
  params: RuleParams[K],
  channel: string,
  note: string,
): RuleCandidate {
  return {
    id: `${ruleId}:${JSON.stringify(params)}`,
    ruleId,
    labelJa: LABELS[ruleId],
    params,
    source: "youtube",
    channel,
    note,
  };
}

export function youtubeCandidates(): RuleCandidate[] {
  const out: RuleCandidate[] = [];

  // —— 1. Rayner Teo (TradingwithRayner) ——
  // 200 EMA trend + 50 EMA value bounce; 20 EMA first-pullback; RSI confluence
  out.push(
    yt(
      "ma_bounce",
      { period: 50, kind: "ema", trendPeriod: 200 },
      "Rayner Teo",
      "200EMAトレンド＋50EMA押し目バウンス",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "ema", trendPeriod: 200 },
      "Rayner Teo",
      "200EMAトレンド＋20EMA初回押し目",
    ),
    yt(
      "ma_bounce",
      { period: 50, kind: "ema" },
      "Rayner Teo",
      "50EMAエリア・オブ・バリュー（トレンドフィルタなし）",
    ),
    yt(
      "ema_cross",
      { fast: 20, slow: 50 },
      "Rayner Teo",
      "EMA20/50 短期モメンタム",
    ),
    yt(
      "ema_cross",
      { fast: 50, slow: 200 },
      "Rayner Teo",
      "EMA50/200 長期トレンド転換",
    ),
    yt(
      "rsi_reversal",
      { period: 14, oversold: 30, overbought: 70 },
      "Rayner Teo",
      "RSI30/70 合流（レンジ寄り）",
    ),
    yt(
      "rsi_reversal",
      { period: 10, oversold: 30, overbought: 70 },
      "Rayner Teo",
      "Connors系 RSI10<30 プルバック近似（W8ENI; 株式向け・FX対照）",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "sma", trendPeriod: 200 },
      "Rayner Teo",
      "BB中帯=SMA20押し目＋200トレンド（KxlUFKPCxeg）",
    ),
    yt(
      "ma_bounce",
      { period: 10, kind: "sma" },
      "Rayner Teo",
      "SMA10尊重トレンド（インサイドバー動画のMAフィルタ）",
    ),
    yt(
      "ma_bounce",
      { period: 50, kind: "ema" },
      "Rayner Teo",
      "EMA50尊重押し（sWI9erEvABc / U0b1G2NoReg）",
    ),
    yt(
      "ma_bounce",
      { period: 50, kind: "sma" },
      "Rayner Teo",
      "SMA50尊重押し",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "sma" },
      "Rayner Teo",
      "SMA20尊重フラッグ／ビルドアップ（bdh7Nnbi_oA）",
    ),
    yt(
      "ma_bounce",
      { period: 50, kind: "ema", trendPeriod: 200 },
      "Rayner Teo",
      "EMA50押し＋200トレンドフィルタ",
    ),
    yt(
      "ma_bounce",
      { period: 21, kind: "ema" },
      "水島 翔",
      "H1 21EMA目安（xJbcGrPSEF8 スキャル解説）",
    ),
    yt(
      "ma_bounce",
      { period: 21, kind: "sma" },
      "水島 翔",
      "SMA21（1_Jm1Z9ws1c MA講義・検証推奨）",
    ),
    yt(
      "ma_bounce",
      { period: 84, kind: "sma" },
      "水島 翔",
      "SMA84=上位足21相当（1_Jm1Z9ws1c）",
    ),
    yt(
      "ma_bounce",
      { period: 21, kind: "sma", trendPeriod: 84 },
      "水島 翔",
      "SMA21押し＋SMA84トレンド",
    ),
    yt(
      "ma_cross",
      { fast: 21, slow: 84 },
      "水島 翔",
      "SMA21/84ゴールデンクロス近似",
    ),
    yt(
      "consol_break",
      { window: 5, maxRangeAtr: 1.0, atrPeriod: 14 },
      "水島 翔",
      "5分レンジ抜け近似（xJbc / ZY0w 水平線＋実体抜け）",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "sma" },
      "FXism 及川圭哉",
      "5分SMA20押し目（-cdkhy6roYM リオン式補助）",
    ),
    yt(
      "ma_bounce",
      { period: 75, kind: "sma" },
      "FXism 及川圭哉",
      "SMA75尊重（及川式・9k-zrrpumdw）",
    ),
    yt(
      "ma_bounce",
      { period: 25, kind: "sma" },
      "迷晴れ",
      "SMA25機能足アタッチ（w_lznnP0k24）",
    ),
    yt(
      "ma_bounce",
      { period: 25, kind: "sma", trendPeriod: 75 },
      "迷晴れ",
      "SMA25押し＋SMA75パーフェクトオーダー近似",
    ),
    yt(
      "ma_cross",
      { fast: 25, slow: 75 },
      "迷晴れ",
      "SMA25/75クロス（参考・遅延）",
    ),
    yt(
      "inside_bar_break",
      { maPeriod: 10, maKind: "sma" },
      "Rayner Teo",
      "インサイドバー→マザー抜け＋SMA10（N23YyEm9Mf4）",
    ),
    yt(
      "inside_bar_break",
      { maPeriod: 21, maKind: "sma" },
      "水島翔",
      "インサイドバー＋SMA21（TL合流・既定）",
    ),
    yt(
      "inside_bar_break",
      {},
      "Rayner Teo",
      "インサイドバー単体ブレイク（対照）",
    ),
    yt(
      "bb_squeeze_break",
      { period: 20, mult: 2, lookback: 20 },
      "Rayner Teo",
      "BBスクイーズ後ブレイク（KxlUFKPCxeg）",
    ),
    yt(
      "bb_squeeze_break",
      { period: 20, mult: 2, lookback: 12 },
      "Rayner Teo",
      "BBスクイーズ短めLB12",
    ),
    yt(
      "bb_squeeze_break",
      { period: 20, mult: 2, lookback: 8 },
      "Rayner Teo",
      "BBスクイーズLB8（G_9gZS02xmA 迷晴れライフサイクル／4gUM ATR低ボラ対照）",
    ),
    yt(
      "bb_squeeze_break",
      { period: 20, mult: 2, lookback: 15 },
      "Rayner Teo",
      "BBスクイーズLB15対照",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 3 },
      "迷晴れ",
      "BB20×3σタッチ（G_9gZS02xmA・既定2.5優位）",
    ),
    yt(
      "consol_break",
      { window: 7, maxRangeAtr: 1.0, atrPeriod: 14 },
      "Rayner Teo",
      "ビルドアップ→ブレイク近似（xTd6nlbcIZc / _BBjCdVfRvU）",
    ),
    yt(
      "consol_break",
      { window: 10, maxRangeAtr: 1.0, atrPeriod: 14 },
      "Rayner Teo",
      "ビルドアップ≥10本（qgdsGbfN-So / dxWug-FsHo0 / eJOvSqcp_Jw）",
    ),
    yt(
      "consol_break",
      { window: 10, maxRangeAtr: 1.2, atrPeriod: 14 },
      "Rayner Teo",
      "ビルドアップ10本 ATR×1.2",
    ),
    yt(
      "swing_break",
      { lookback: 1 },
      "Rayner Teo",
      "前日高安ブレイク近似（jL0KRUEfFV4 platinum momentum）",
    ),
    yt(
      "swing_break",
      { lookback: 2 },
      "Rayner Teo",
      "直近2本高安ブレイク",
    ),
    yt(
      "swing_break",
      { lookback: 200 },
      "Rayner Teo",
      "Donchian200終値ブレイク近似（ggnIGZiDoFY futures trend）",
    ),
    yt(
      "swing_break",
      { lookback: 100 },
      "Rayner Teo",
      "Donchian100終値ブレイク近似",
    ),
    yt(
      "swing_break",
      { lookback: 55 },
      "Rayner Teo",
      "Donchian55終値ブレイク近似",
    ),
    yt(
      "macd_hist_flip",
      { fast: 12, slow: 26, signal: 9 },
      "Rayner Teo",
      "MACDヒスト転換トレンド確認（HUAALTnKyIM）",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2.5, trendPeriod: 200 },
      "Rayner Teo",
      "BB2.5プルバック+200SMA（ybigcO913kc mean-rev・FX対照）",
    ),
    yt(
      "rsi_reversal",
      { period: 2, oversold: 10, overbought: 90 },
      "Rayner Teo",
      "Connors系 RSI2 極端帯（NheeZ94_Ajk mean-rev 対照・FX）",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2.5, trendPeriod: 200 },
      "Rayner Teo",
      "BB20×2.5ストレッチ＋SMA200トレンド（CxFv_EUY0ZA株式系・FX対照）",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2.5 },
      "Rayner Teo",
      "BB20×2.5ストレッチ単体（対照）",
    ),
    yt(
      "false_break",
      { lookback: 10 },
      "Rayner Teo",
      "フェイクブレイク反転 LB10（ScxDvXVX5yc / up0Emsq9MFg / GS3-fE94jvk）",
    ),
    yt(
      "false_break",
      { lookback: 20 },
      "Rayner Teo",
      "フェイクブレイク反転 LB20",
    ),
    yt(
      "false_break",
      { lookback: 12 },
      "Rayner Teo",
      "フェイクブレイク LB12（迷晴れ合戦跡 zSCh / Rion天井ピン QLri →既定）",
    ),
    yt(
      "false_break",
      { lookback: 20, trendPeriod: 20, trendKind: "sma" },
      "FXism",
      "天井ピン＋SMA20フィルタ対照（QLri・n=4 fragile）",
    ),
    yt(
      "false_break",
      { lookback: 10, trendPeriod: 50, trendKind: "sma" },
      "Rayner Teo",
      "フェイクブレイク＋SMA50トレンド（AoV合流）",
    ),
    yt(
      "false_break",
      { lookback: 10, trendPeriod: 20, trendKind: "sma" },
      "Rayner Teo",
      "フェイクブレイク＋SMA20強トレンド（15PaaZWXJr4）",
    ),
    yt(
      "ma_bounce",
      { period: 50, kind: "sma" },
      "Rayner Teo",
      "SMA50 AoV押し（ImxupRz_zQY）",
    ),
    yt(
      "swing_break",
      { lookback: 20 },
      "Rayner Teo",
      "強トレンド中ブレイク近似（15PaaZWXJr4 MA20ガイド対照）",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "sma" },
      "Rayner Teo",
      "強トレンド=SMA20尊重の押し（PQxLrUZkZtY）",
    ),
    yt(
      "swing_break",
      { lookback: 12, trendPeriod: 20, trendKind: "sma" },
      "Rayner Teo",
      "強トレンド中のスイングブレイク＋SMA20近傍（PQxLr）",
    ),
    yt(
      "consol_break",
      { window: 5, maxRangeAtr: 1.0, atrPeriod: 14 },
      "Rayner Teo",
      "ダブルトップ/H&S等のビルドアップ抜け近似（DF9u / T5uZ）",
    ),
    yt(
      "double_bottom_break",
      {
        lookback: 48,
        minSeparation: 6,
        maxSeparation: 36,
        troughTolerancePct: 0.0018,
        necklineBufferAtr: 0.08,
        atrPeriod: 14,
      },
      "Rayner Teo",
      "Wボトム→ネックライン上抜け（反転パターン）",
    ),
    yt(
      "double_top_break",
      {
        lookback: 48,
        minSeparation: 6,
        maxSeparation: 36,
        peakTolerancePct: 0.0018,
        necklineBufferAtr: 0.08,
        atrPeriod: 14,
      },
      "Rayner Teo",
      "Mトップ→ネックライン下抜け（反転パターン）",
    ),
    yt(
      "consol_break",
      { window: 20, maxRangeAtr: 1.5, atrPeriod: 14 },
      "Rayner Teo",
      "ビルドアップ〜20本+20MA近似（OrGChv83PDI sniper）",
    ),
    yt(
      "consol_break",
      { window: 40, maxRangeAtr: 2.0, atrPeriod: 14 },
      "Rayner Teo",
      "ビルドアップ〜40本近似（OrGChv sniper）",
    ),
    yt(
      "consol_break",
      { window: 80, maxRangeAtr: 2.5, atrPeriod: 14 },
      "Rayner Teo",
      "ビルドアップ≥80本近似（OrGChv83PDI）",
    ),
    yt(
      "consol_break",
      { window: 20, maxRangeAtr: 1.2, atrPeriod: 14 },
      "Rayner Teo",
      "ビルドアップ20本 ATR×1.2（対照）",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "ema" },
      "Rayner Teo",
      "初回押し目20EMA（OrGChv / 7dPta sniper pullback）",
    ),
    yt(
      "false_break",
      { lookback: 20, trendPeriod: 20, trendKind: "ema" },
      "Rayner Teo",
      "フェイクブレイク＋EMA20（OrGChv sniper合流）",
    ),
    yt(
      "rsi_reversal",
      { period: 14, oversold: 25, overbought: 80 },
      "FXism 及川圭哉",
      "RSI14 25/80（ahxEp95OjPo・ワイルダー70失敗回避）",
    ),
    yt(
      "ma_bounce",
      { period: 5, kind: "sma" },
      "Rayner Teo",
      "MAブレイク＝終値でSMA5超え（5PPwegRoBmY 押し目エントリトリガ）",
    ),
    yt(
      "ma_bounce",
      { period: 5, kind: "sma", trendPeriod: 50 },
      "Rayner Teo",
      "SMA5ブレイク＋SMA50トレンド（5PPweg / npNgx AoV）",
    ),
    yt(
      "ma_bounce",
      { period: 5, kind: "sma", trendPeriod: 200 },
      "Rayner Teo",
      "SMA5ブレイク＋SMA200フィルタ",
    ),
    yt(
      "swing_break",
      { lookback: 20 },
      "Rayner Teo",
      "Donchian20上下バンド終値ブレイク（rAVEsHLnr9o）",
    ),
    yt(
      "ma_bounce",
      { period: 100, kind: "sma" },
      "Rayner Teo",
      "弱トレンド深い押し＝SMA100 AoV（x95peuh08P4）",
    ),
    yt(
      "ma_bounce",
      { period: 100, kind: "ema" },
      "Rayner Teo",
      "弱トレンド深い押し＝EMA100 AoV",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "ema", trendPeriod: 50 },
      "Rayner Teo",
      "強トレンド20EMA押し＋50EMA方向（KGSdkf / hvjOEWm）",
    ),
    yt(
      "ma_cross",
      { fast: 20, slow: 100 },
      "Rayner Teo",
      "SMA20/100 短期×中期（EbFUuSmuhVs トレンド定義）",
    ),
    yt(
      "ma_cross",
      { fast: 100, slow: 200 },
      "Rayner Teo",
      "SMA100/200 中期×長期（EbFUu）",
    ),
    yt(
      "ema_cross",
      { fast: 20, slow: 50 },
      "Rayner Teo",
      "EMA20/50 トレンド終焉・収縮（wYSyCuM72i0）",
    ),
    yt(
      "swing_break",
      { lookback: 20, trendPeriod: 100, trendKind: "sma" },
      "Rayner Teo",
      "Donchian20＋SMA100フィルタ",
    ),
    yt(
      "false_break",
      { lookback: 20, trendPeriod: 50, trendKind: "ema" },
      "Rayner Teo",
      "フェイクブレイク＋EMA50（wYSy / hvjOE）",
    ),
    yt(
      "ma_cross",
      { fast: 5, slow: 25 },
      "JIN FX",
      "SMA5/25ゴールデンクロス（nIYCWAlghhE TradingView応用）",
    ),
  );

  // —— 2. オレ的ゲーム速報JIN FX ——
  // 200日MA中心；RSI+MACDクロスは確認用。ファンダ主体のため指標は控えめ
  out.push(
    yt(
      "ma_cross",
      { fast: 50, slow: 200 },
      "JIN FX",
      "200日MA中心のスイング（50/200クロス近似）",
    ),
    yt(
      "ma_bounce",
      { period: 200, kind: "sma" },
      "JIN FX",
      "200SMAタッチ反発",
    ),
    yt(
      "macd_hist_flip",
      { fast: 12, slow: 26, signal: 9 },
      "JIN FX",
      "MACDヒスト転換（デッド/ゴールデン確認）",
    ),
    yt(
      "rsi_reversal",
      { period: 14, oversold: 30, overbought: 70 },
      "JIN FX",
      "RSI反転確認",
    ),
  );

  // —— 3. 水島 翔 ——
  // 水平線・ダウ・MTFが主。インジはほぼ使わない → 近似のみ
  out.push(
    yt(
      "bb_touch",
      { period: 20, mult: 2 },
      "水島 翔",
      "レンジ端近似（水平線ブレイクの代理・弱）",
    ),
    yt(
      "ma_cross",
      { fast: 20, slow: 60 },
      "水島 翔",
      "上位足方向の粗いトレンド代理",
    ),
    yt(
      "ema_cross",
      { fast: 12, slow: 48 },
      "水島 翔",
      "MTF方向の粗いEMA代理",
    ),
  );

  // —— 4. FXism 及川圭哉 ——
  // SMA5/12/20、75、BB基準20、パーフェクトオーダー近似
  out.push(
    yt(
      "ma_cross",
      { fast: 5, slow: 20 },
      "FXism 及川圭哉",
      "5SMA/20SMA（BB基準線）クロス",
    ),
    yt(
      "ma_cross",
      { fast: 5, slow: 12 },
      "FXism 及川圭哉",
      "5/12SMA 短期信号機",
    ),
    yt(
      "ma_cross",
      { fast: 12, slow: 75 },
      "FXism 及川圭哉",
      "12/75SMA 中期クロス",
    ),
    yt(
      "ma_cross",
      { fast: 20, slow: 75 },
      "FXism 及川圭哉",
      "20/75SMA 並び・PO近似",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "sma", trendPeriod: 75 },
      "FXism 及川圭哉",
      "20SMA押し＋75SMA方向",
    ),
    yt(
      "ma_bounce",
      { period: 10, kind: "sma" },
      "FXism 及川圭哉",
      "10SMA（MTF短縮）押し戻り",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2 },
      "FXism 及川圭哉",
      "ボリンジャー±2σ（基準線20）",
    ),
  );

  // —— 5. クロユキFX（full-watch pass extracts） ——
  // 200SMA傾きで目線固定＋押し目；スイングブレイク；停滞抜け
  out.push(
    yt(
      "ma_bounce",
      { period: 200, kind: "sma" },
      "クロユキFX",
      "200SMA傾き順張り・押し戻りバウンス",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "sma", trendPeriod: 200 },
      "クロユキFX",
      "200SMA目線＋20SMA押し目",
    ),
    yt(
      "ma_bounce",
      { period: 50, kind: "sma", trendPeriod: 200 },
      "クロユキFX",
      "200SMA目線＋50SMA押し目",
    ),
    yt(
      "ma_cross",
      { fast: 20, slow: 200 },
      "クロユキFX",
      "20/200SMA 方向一致近似",
    ),
    yt(
      "ma_cross",
      { fast: 50, slow: 200 },
      "クロユキFX",
      "50/200SMA グランビル近似",
    ),
    yt(
      "swing_break",
      { lookback: 20, trendPeriod: 200, trendKind: "sma" },
      "クロユキFX",
      "押し安値/戻り高値ブレイク＋200SMA傾きフィルタ（ZOM9y/gUU56）",
    ),
    yt(
      "swing_break",
      { lookback: 12, trendPeriod: 200, trendKind: "sma" },
      "クロユキFX",
      "短めスイングブレイク＋200SMA（fyWBG スイングハイロー近似）",
    ),
    yt(
      "swing_break",
      { lookback: 20 },
      "クロユキFX",
      "スイングブレイク単体（傾きフィルタなし・対照）",
    ),
    yt(
      "swing_break",
      { lookback: 55, trendPeriod: 200, trendKind: "sma" },
      "クロユキFX",
      "広めスイング（4H相当のH1近似）＋200SMA",
    ),
    yt(
      "consol_break",
      { window: 5, maxRangeAtr: 1.2, atrPeriod: 14 },
      "クロユキFX",
      "停滞≥5本→実体抜け（GPDEm スキャル近似・H1）",
    ),
    yt(
      "consol_break",
      { window: 7, maxRangeAtr: 1.0, atrPeriod: 14 },
      "クロユキFX",
      "停滞7本・よりタイトなレンジ抜け",
    ),
    yt(
      "consol_break",
      { window: 5, maxRangeAtr: 1.5, atrPeriod: 14 },
      "クロユキFX",
      "停滞5本・緩めATR許容",
    ),
    yt(
      "consol_break",
      { window: 8, maxRangeAtr: 1.5, atrPeriod: 14 },
      "迷晴れ",
      "小競り合い（fight-zone）後ブレイク近似（sfR6qoGVOso）→既定",
    ),
    yt(
      "consol_break",
      { window: 8, maxRangeAtr: 1.2, atrPeriod: 14 },
      "迷晴れ",
      "fight-zone 8本 ATR×1.2（n=4 fragile・DROP promote）",
    ),
    yt(
      "bb_touch",
      { period: 21, mult: 3 },
      "JIN",
      "JFX小林 BB21×3σ利確/逆張り（eQdSM・既定2.5優位）",
    ),
    yt(
      "ma_cross",
      { fast: 5, slow: 21 },
      "JIN",
      "JFX 5/21角度クロス（eQdSM・DROP wr32%）",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2 },
      "FXism",
      "佐藤 BB20×2σ close突破トレンドフォロー（HlhPF・対照・既定2.5 mean-rev）",
    ),
    yt(
      "ma_bounce",
      { period: 200, kind: "sma", trendPeriod: 200 },
      "クロユキFX",
      "200SMAタッチ＋傾き（DaHHu 目線必須のバウンス）",
    ),
    yt(
      "ma_bounce",
      { period: 200, kind: "ema", trendPeriod: 20 },
      "クロユキFX",
      "200W近似: H1 20EMA方向＋M1 200EMA付近（H1上で近似）",
    ),
    yt(
      "rsi_reversal",
      { period: 9, oversold: 30, overbought: 70 },
      "クロユキFX",
      "RSI9 トリプル/耳パターン近似（30/70帯）",
    ),
    yt(
      "rsi_reversal",
      { period: 9, oversold: 20, overbought: 80 },
      "クロユキFX",
      "RSI9 深め帯（20/80）",
    ),
    yt(
      "rsi_reversal",
      { period: 2, oversold: 30, overbought: 70 },
      "クロユキFX",
      "TF-policy H1 high-WR: RSI2 30/70 (n≫ RSI9)",
    ),
  );

  // —— 6. 迷晴れFX ——
  // 環境認識＋レジサポ主体；20SMAランデブー、乖離警戒
  out.push(
    yt(
      "ma_bounce",
      { period: 20, kind: "sma" },
      "迷晴れFX",
      "20SMAランデブー（押し戻りタイミング）",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "sma", trendPeriod: 75 },
      "迷晴れFX",
      "20SMA＋上位75近似の環境フィルタ",
    ),
    yt(
      "ma_cross",
      { fast: 20, slow: 75 },
      "迷晴れFX",
      "20/75SMA 環境の向き",
    ),
    yt(
      "rsi_reversal",
      { period: 14, oversold: 30, overbought: 70 },
      "迷晴れFX",
      "RSIは補助（環境優先の合流）",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2 },
      "迷晴れFX",
      "端っこ警戒の代理（レンジ端）",
    ),
  );

  // —— Pass58 resume (2026-12-06): web guides + soft YT leftovers ——
  out.push(
    yt(
      "ema_cross",
      { fast: 9, slow: 21 },
      "web:ForexGeek",
      "USD/JPY scalp EMA9/21（Pass58 DROP vs floors）",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "sma", trendPeriod: 50 },
      "web:daytrading.com",
      "USD/JPY MA20 bounce + MA50 filter（Pass58 DROP）",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2 },
      "web:FXGlory",
      "BB20×2 textbook；5m/30m PASS → 5m pack uses ×1.5",
    ),
    yt(
      "rsi_reversal",
      { period: 10, oversold: 30, overbought: 70 },
      "web:Connors/FXGlory",
      "RSI10 30/70 → PROMOTE 15m pack Pass58",
    ),
    yt(
      "rsi_reversal",
      { period: 9, oversold: 30, overbought: 70 },
      "クロユキFX",
      "RSI9 30/70 → PROMOTE 5m/30m packs Pass58",
    ),
    yt(
      "false_break",
      { lookback: 50 },
      "Rayner Teo",
      "FB LB50 → PROMOTE 5m pack Pass58（1m ret DROP）",
    ),
    yt(
      "false_break",
      { lookback: 24 },
      "FX王子",
      "wick-reject FB LB24 → PROMOTE 30m pack Pass58",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 1.5 },
      "web:IG",
      "BB×1.5 → PROMOTE 5m pack Pass58",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 1 },
      "水島翔",
      "BB×1 range-edge → PROMOTE 15m pack Pass58",
    ),
    yt(
      "bb_squeeze_break",
      { period: 20, mult: 2, lookback: 20 },
      "Rayner Teo",
      "squeeze LB20 → PROMOTE 1m HOLD Pass58",
    ),
    yt(
      "consol_break",
      { window: 10, maxRangeAtr: 1.5, atrPeriod: 14 },
      "迷晴れFX",
      "consol 10/1.5 → PROMOTE 1m HOLD Pass58",
    ),
  );

  // —— Pass59 always-on demote/learn (2026-12-06) ——
  out.push(
    yt(
      "rsi_reversal",
      { period: 7, oversold: 30, overbought: 70 },
      "クロユキFX",
      "RSI7 30/70 → PROMOTE 1m Pass59 (replace RSI14 ret≈0)",
    ),
    yt(
      "rsi_reversal",
      { period: 7, oversold: 20, overbought: 80 },
      "クロユキFX",
      "RSI7 20/80 → PROMOTE 5m Pass59",
    ),
    yt(
      "rsi_reversal",
      { period: 14, oversold: 40, overbought: 60 },
      "web:IG",
      "RSI14 40/60 shallow → PROMOTE 30m Pass59",
    ),
    yt(
      "rsi_reversal",
      { period: 12, oversold: 23, overbought: 77 },
      "web:study",
      "RSI12 23/77 USDJPY paper (KEEP候補; H1 n=15)",
    ),
    yt(
      "false_break",
      { lookback: 40 },
      "FX王子",
      "FB LB40 → PROMOTE 15m Pass59",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 1.2 },
      "オリーch",
      "BB×1.2 short-TF PASS; desk BB params kept where higher score",
    ),
  );

  // —— Pass60 gaitame / TradeLIFE / YT (2026-12-06) ——
  out.push(
    yt(
      "bb_touch",
      { period: 21, mult: 2 },
      "web:gaitame",
      "GFX default BB21×2 → PROMOTE 5m Pass60",
    ),
    yt(
      "bb_touch",
      { period: 21, mult: 2.5 },
      "web:gaitame",
      "BB21×2.5 → PROMOTE H1 Pass60 (fix weak ret on BB20×2.5)",
    ),
    yt(
      "false_break",
      { lookback: 18 },
      "FX王子",
      "FB LB18 → PROMOTE 4h Pass60",
    ),
    yt(
      "bb_squeeze_break",
      { period: 21, mult: 2, lookback: 12 },
      "web:gaitame",
      "vol-breakout squeeze≈LB12 (Pass60 DROP vs floors on short TF)",
    ),
    yt(
      "ma_cross",
      { fast: 20, slow: 100 },
      "web:gaitame",
      "SMA20/100 GC textbook (Pass60 DROP)",
    ),
    yt(
      "inside_bar_break",
      { maPeriod: 10, maKind: "sma" },
      "Rayner Teo",
      "IB+SMA10 4h ret+1.61% but WR54% — skip promote (weak WR)",
    ),
  );

  // —— Pass61 幻冬舎GO 7STEP + YT (2026-12-06) ——
  out.push(
    yt(
      "ma_cross",
      { fast: 5, slow: 30 },
      "web:GO",
      "7STEP SMA5/30 GC on 15m stated TF — DROP wr25% ret−",
    ),
    yt(
      "ma_bounce",
      { period: 5, kind: "sma", trendPeriod: 30 },
      "web:GO",
      "7STEP 2nd-bounce≈MA5+30 — DROP on 15m",
    ),
    yt(
      "rsi_reversal",
      { period: 9, oversold: 30, overbought: 70 },
      "web:GO",
      "7STEP RSI30 bounce proxy — KEEP候補 15m; H1 RSI14 kept (better ret)",
    ),
    yt(
      "rsi_reversal",
      { period: 8, oversold: 25, overbought: 75 },
      "クロユキFX",
      "RSI8 25/75 → PROMOTE 5m Pass61 wr78.2% ret+0.78% n=78",
    ),
    yt(
      "bb_touch",
      { period: 21, mult: 3 },
      "web:GO",
      "BB21×3 extreme — 15m PASS but BB×1 desk kept (higher score)",
    ),
    yt(
      "bb_squeeze_break",
      { period: 21, mult: 2, lookback: 21 },
      "web:GO",
      "squeeze→BO LB21 — Pass61 short-TF floors fail / inferior",
    ),
  );

  // —— Pass62 Investopedia S/R + IG (2026-12-06) ——
  out.push(
    yt(
      "consol_break",
      { window: 9, maxRangeAtr: 1.5, atrPeriod: 14 },
      "web:Investopedia",
      "range then BO 9/1.5 → PROMOTE 1m Pass62 wr64.9% ret+0.08% n=37",
    ),
    yt(
      "false_break",
      { lookback: 28 },
      "web:Investopedia",
      "failed-break FB LB28 → PROMOTE 4h Pass62 wr67.7% ret+1.09% n=31 (ret-beats LB18)",
    ),
    yt(
      "rsi_reversal",
      { period: 14, oversold: 35, overbought: 65 },
      "web:IG",
      "RSI14 35/65 mid → PROMOTE 1h Pass62 score-beats 30/70; 1m rejected (ret WEAK)",
    ),
    yt(
      "swing_break",
      { lookback: 20, trendPeriod: 50, trendKind: "sma" },
      "web:Investopedia",
      "swing BO + SMA50 — Pass62 floors fail / inferior vs desk FB",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2.2 },
      "web:IG",
      "BB20×2.2 — Pass62 NEW★ on several TFs but desk BB kept (score)",
    ),
  );

  // —— Pass63 BabyPips / BacktestingMax / DRAWUP (2026-12-06) ——
  out.push(
    yt(
      "false_break",
      { lookback: 13 },
      "web:Investopedia",
      "FB LB13 → PROMOTE 1m Pass63 wr66.4% ret+0.06% n=418",
    ),
    yt(
      "false_break",
      { lookback: 20 },
      "web:BabyPips",
      "FB LB20 → PROMOTE 4h Pass63 score-beats LB28 wr74.5% ret+0.56% n=47",
    ),
    yt(
      "rsi_reversal",
      { period: 2, oversold: 30, overbought: 70 },
      "web:DRAWUP",
      "RSI2 30/70 4h PASS but skipped (fragile / low score vs desk)",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2 },
      "web:BabyPips",
      "BB20×2 classic — Pass63 NEW★ 30m but BB×2.5 desk kept (higher score)",
    ),
    yt(
      "swing_break",
      { lookback: 100 },
      "web:BacktestingMax",
      "S/R swing LB100 — Pass63 floors fail / inferior vs FB desk",
    ),
  );

  // —— Pass64 Formiq MACD/BB + OpoFinance (2026-12-06) ——
  out.push(
    yt(
      "bb_touch",
      { period: 30, mult: 2.5 },
      "web:Formiq",
      "BB30×2.5 → PROMOTE 1h Pass64 ret-beats BB21×2.5 wr70.3% ret+0.44% n=64",
    ),
    yt(
      "bb_touch",
      { period: 10, mult: 2 },
      "web:Formiq",
      "BB10×2 → PROMOTE 4h Pass64 ret-beats BB20×1.5 wr70% ret+0.69% n=60",
    ),
    yt(
      "rsi_reversal",
      { period: 14, oversold: 40, overbought: 60 },
      "web:Formiq",
      "RSI14 40/60 → PROMOTE 4h Pass64 wr77.8% ret+1.00% n=27",
    ),
    yt(
      "macd_hist_flip",
      { fast: 12, slow: 26, signal: 9 },
      "web:Formiq",
      "MACD 12/26/9 classic — Pass64 floors fail / inferior vs desk",
    ),
    yt(
      "ema_cross",
      { fast: 5, slow: 10 },
      "web:OpoFinance",
      "EMA5/10 scalp — Pass64 floors fail on short TFs",
    ),
  );

  // —— Pass65 USDJPY carry-trend + P64 leftovers (2026-12-06) ——
  out.push(
    yt(
      "false_break",
      { lookback: 32 },
      "web:BacktestingMax",
      "FB LB32 → PROMOTE 4h Pass65 ret-beats LB20 wr66.7% ret+1.02% n=27",
    ),
    yt(
      "ema_cross",
      { fast: 9, slow: 21 },
      "web:carry-trend",
      "Carry EMA9/21 — Pass65 floors fail / inferior vs desk",
    ),
    yt(
      "rsi_reversal",
      { period: 14, oversold: 45, overbought: 55 },
      "web:carry-trend",
      "RSI mid50 band — Pass65 NEW★ several TFs but desk RSI kept (score)",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2 },
      "web:Formiq",
      "BB20×2 — Pass65 30m strong but BB×2.5 desk kept (higher score)",
    ),
  );

  // —— Pass66 Donchian/Ichimoku/Keltner + P65 leftovers (2026-12-06) ——
  out.push(
    yt(
      "false_break",
      { lookback: 52 },
      "web:Ichimoku",
      "FB LB52 → PROMOTE 15m Pass66 score/ret-beats FB40 wr77.0% ret+0.53% n=74",
    ),
    yt(
      "false_break",
      { lookback: 26 },
      "web:Ichimoku",
      "FB LB26 — Pass66 4h score-beat FB32 but ret regresses; kept LB32",
    ),
    yt(
      "swing_break",
      { lookback: 20 },
      "web:Donchian",
      "Donchian swing BO — Pass66 floors fail / inferior vs desk FB",
    ),
    yt(
      "bb_squeeze_break",
      { period: 20, mult: 2, lookback: 20 },
      "web:Keltner",
      "Keltner≈BB squeeze — Pass66 no preferN beat vs live packs",
    ),
  );

  // —— Pass67 W/M double + inside-bar + MACD + P66 leftovers (2026-12-06) ——
  out.push(
    yt(
      "inside_bar_break",
      { maPeriod: 9, maKind: "ema" },
      "web:Rayner",
      "Inside+EMA9 — Pass67 4h floors pass wr54.3% ret+1.60% n=35 but WR<55% weak gate; not promoted",
    ),
    yt(
      "double_bottom_break",
      {
        lookback: 48,
        minSeparation: 6,
        maxSeparation: 36,
        troughTolerancePct: 0.0018,
        necklineBufferAtr: 0.08,
        atrPeriod: 14,
      },
      "web:structure",
      "Double bottom — Pass67 n=1 all TFs (floor fail); still encoded",
    ),
    yt(
      "macd_hist_flip",
      { fast: 12, slow: 26, signal: 9 },
      "web:Formiq",
      "MACD hist — Pass67 WR≪50% all TFs; rejected",
    ),
    yt(
      "false_break",
      { lookback: 26 },
      "web:Ichimoku",
      "FB LB26 — Pass67 4h score-hint again; ret still below FB32; kept LB32",
    ),
  );

  // —— Pass68 MA bounce / consol ATR + P67 leftovers (2026-12-06) ——
  out.push(
    yt(
      "ma_bounce",
      { period: 20, kind: "ema", trendPeriod: 200 },
      "web:Rayner",
      "EMA20+200 bounce — Pass68 WR≪50% all TFs; rejected",
    ),
    yt(
      "ema_cross",
      { fast: 20, slow: 50 },
      "web:Rayner",
      "EMA20/50 — Pass68 floors fail / inferior vs desk",
    ),
    yt(
      "consol_break",
      { window: 12, maxRangeAtr: 1.5, atrPeriod: 14 },
      "web:structure",
      "Consol 12/1.5 — Pass68 1m floors pass n=15 < preferN; desk consol9 kept",
    ),
    yt(
      "false_break",
      { lookback: 26 },
      "web:Ichimoku",
      "FB LB26 — Pass68 4h score-hint again; ret still below FB32; kept LB32",
    ),
  );

  // —— Pass69 FB/RSI/BB grids + P68 leftovers (2026-12-06) ——
  out.push(
    yt(
      "false_break",
      { lookback: 55 },
      "web:FB-grid",
      "FB LB55 → PROMOTE 15m Pass69 score-beats LB52 wr80.6% ret+0.60% n=72",
    ),
    yt(
      "false_break",
      { lookback: 40 },
      "web:FB-grid",
      "FB LB40 → PROMOTE 4h Pass69 score/ret-beats LB32 wr73.9% ret+1.39% n=23",
    ),
    yt(
      "bb_touch",
      { period: 10, mult: 1.5 },
      "web:BB-grid",
      "BB10×1.5 → PROMOTE 1m+15m Pass69 ret-beats BB20×1",
    ),
    yt(
      "rsi_reversal",
      { period: 10, oversold: 35, overbought: 65 },
      "web:RSI-grid",
      "RSI10 35/65 → PROMOTE 30m Pass69 score-beats RSI14 40/60",
    ),
    yt(
      "rsi_reversal",
      { period: 5, oversold: 30, overbought: 70 },
      "web:RSI-grid",
      "RSI5 30/70 → PROMOTE 1h Pass69 ret-beats RSI14 35/65",
    ),
    yt(
      "rsi_reversal",
      { period: 12, oversold: 30, overbought: 70 },
      "web:RSI-grid",
      "RSI12 30/70 — Pass69 1m score-hint but ret WEAK; rejected",
    ),
  );

  // —— Pass70 swing/ma grids + P69 leftovers (2026-12-06) ——
  out.push(
    yt(
      "false_break",
      { lookback: 48 },
      "web:FB-grid",
      "FB LB48 → PROMOTE 15m Pass70 ret-beats LB55 wr76.9% ret+0.72% n=78",
    ),
    yt(
      "swing_break",
      { lookback: 20 },
      "web:swing-grid",
      "Swing BO grid — Pass70 floors fail all TFs",
    ),
    yt(
      "ma_cross",
      { fast: 20, slow: 50 },
      "web:ma-cross",
      "MA/EMA crosses — Pass70 floors fail all TFs",
    ),
    yt(
      "rsi_reversal",
      { period: 9, oversold: 25, overbought: 75 },
      "web:RSI-grid",
      "RSI9 25/75 — Pass70 5m near-miss again (scoreΔ<0.025, ret↓)",
    ),
  );

  // —— Pass71 BB squeeze + consol + FB-trend + P70 leftovers (2026-12-06) ——
  out.push(
    yt(
      "bb_squeeze_break",
      { period: 20, mult: 2, lookback: 20 },
      "web:squeeze",
      "BB squeeze grid — Pass71 no preferN WR≥55% beat; rejected",
    ),
    yt(
      "consol_break",
      { window: 10, maxRangeAtr: 1.5, atrPeriod: 14 },
      "web:consol",
      "Consol denser sweep — Pass71 no promote vs desk consol9",
    ),
    yt(
      "false_break",
      { lookback: 40, trendPeriod: 100, trendKind: "ema" },
      "web:FB-trend",
      "FB+trend filter — Pass71 no score/ret beat vs plain FB packs",
    ),
  );

  // —— Pass72 short RSI + BB/FB fine + P71 leftovers (2026-12-06) ——
  out.push(
    yt(
      "false_break",
      { lookback: 49 },
      "web:FB-fine",
      "FB LB49 → PROMOTE 5m Pass72 ret-beats LB50 wr73.6% ret+0.78% n=235",
    ),
    yt(
      "rsi_reversal",
      { period: 4, oversold: 30, overbought: 70 },
      "web:RSI-short",
      "RSI4 30/70 → PROMOTE 1h Pass72 score/ret-beats RSI5 wr71.3% ret+0.78% n=129",
    ),
    yt(
      "rsi_reversal",
      { period: 11, oversold: 30, overbought: 70 },
      "web:RSI-short",
      "RSI11 30/70 — Pass72 1m score-hint but ret WEAK; rejected",
    ),
    yt(
      "rsi_reversal",
      { period: 9, oversold: 25, overbought: 75 },
      "web:RSI-short",
      "RSI9 25/75 — Pass72 5m near-miss again (scoreΔ<0.025, ret↓)",
    ),
  );

  // —— Pass73 BB+trend + RSI9 family + FB micro + P72 leftovers (2026-12-06) ——
  out.push(
    yt(
      "rsi_reversal",
      { period: 8, oversold: 20, overbought: 80 },
      "web:RSI9-family",
      "RSI8 20/80 → PROMOTE 1h Pass73 ret-beats RSI4 wr71.4% ret+1.04% n=21",
    ),
    yt(
      "bb_touch",
      { period: 20, mult: 2, trendPeriod: 200 },
      "web:BB-trend",
      "BB+trend filter — Pass73 no preferN WR≥55% beat",
    ),
    yt(
      "rsi_reversal",
      { period: 10, oversold: 28, overbought: 72 },
      "web:RSI9-family",
      "RSI10 28/72 — Pass73 5m near-miss (score/ret mild; under gates)",
    ),
    yt(
      "rsi_reversal",
      { period: 9, oversold: 25, overbought: 75 },
      "web:RSI9-family",
      "RSI9 25/75 — Pass73 5m near-miss again",
    ),
  );

  // —— Pass74 champion retest + consol hunt + P73 leftovers (2026-12-06) ——
  out.push(
    yt(
      "rsi_reversal",
      { period: 4, oversold: 30, overbought: 70 },
      "web:champ-RSI",
      "RSI4 30/70 — Pass74 1h score-hint vs RSI8 but ret regresses; kept RSI8",
    ),
    yt(
      "rsi_reversal",
      { period: 9, oversold: 25, overbought: 75 },
      "web:champ-RSI",
      "RSI9 25/75 — Pass74 5m near-miss again (scoreΔ<0.025, ret↓)",
    ),
    yt(
      "rsi_reversal",
      { period: 10, oversold: 28, overbought: 72 },
      "web:champ-RSI",
      "RSI10 28/72 — Pass74 5m near-miss (mild score/ret under gates)",
    ),
    yt(
      "consol_break",
      { window: 8, maxRangeAtr: 1.5, atrPeriod: 14 },
      "web:consol-hunt",
      "Consol enable hunt — Pass74 no preferN WR≥55% new TF enable",
    ),
  );

  // —— Pass75 ma_bounce + RSI9 micro + FB/BB near-miss + P74 leftovers (2026-12-06) ——
  out.push(
    yt(
      "bb_touch",
      { period: 22, mult: 2.5 },
      "web:BB-near",
      "BB22×2.5 → PROMOTE 4h Pass75 ret-beats BB10×2 wr71.4% ret+0.96% n=21",
    ),
    yt(
      "rsi_reversal",
      { period: 4, oversold: 30, overbought: 70 },
      "web:RSI-short",
      "RSI4 30/70 — Pass75 1h score-hint vs RSI8 but ret regresses again; kept RSI8",
    ),
    yt(
      "rsi_reversal",
      { period: 10, oversold: 26, overbought: 74 },
      "web:RSI9-micro",
      "RSI10 26/74 — Pass75 5m near-miss (scoreΔ+0.023 < 0.025, ret↓)",
    ),
    yt(
      "ma_bounce",
      { period: 20, kind: "sma" },
      "web:ma-bounce",
      "MA bounce enable hunt — Pass75 no preferN WR≥55% new TF enable",
    ),
  );

  // —— Pass76 4h BB fine + RSI asym + inside hunt + P75 leftovers (2026-12-06) ——
  out.push(
    yt(
      "rsi_reversal",
      { period: 9, oversold: 25, overbought: 78 },
      "web:RSI-asym",
      "RSI9 25/78 → PROMOTE 5m Pass76 score-beats RSI8 25/75 wr80.0% score0.910 n=50",
    ),
    yt(
      "rsi_reversal",
      { period: 4, oversold: 30, overbought: 70 },
      "web:RSI-short",
      "RSI4 30/70 — Pass76 1h score-hint vs RSI8 but ret regresses; kept RSI8",
    ),
    yt(
      "bb_touch",
      { period: 21, mult: 2.5 },
      "web:BB-4h-fine",
      "4h BB fine around 22×2.5 — Pass76 no neighbor beat; kept BB22×2.5",
    ),
    yt(
      "inside_bar_break",
      { maPeriod: 10, maKind: "sma" },
      "web:inside-hunt",
      "Inside-bar enable hunt — Pass76 no preferN WR≥55% new TF enable",
    ),
  );

  // —— Pass77 RSI9 fine + squeeze/swing hunt + FB near + P76 leftovers (2026-12-06) ——
  out.push(
    yt(
      "rsi_reversal",
      { period: 9, oversold: 26, overbought: 77 },
      "web:RSI9-fine",
      "RSI9 26/77 → PROMOTE 5m Pass77 ret-beats RSI9 25/78 wr79.3% ret+0.78% n=58",
    ),
    yt(
      "rsi_reversal",
      { period: 9, oversold: 25, overbought: 79 },
      "web:RSI9-fine",
      "RSI9 25/79 → PROMOTE 1h Pass77 score-beats RSI8 20/80 wr73.1% score0.785 n=26",
    ),
    yt(
      "bb_squeeze_break",
      { period: 20, mult: 2, lookback: 20 },
      "web:squeeze",
      "BB squeeze enable hunt — Pass77 no preferN WR≥55% new TF enable",
    ),
    yt(
      "swing_break",
      { lookback: 20 },
      "web:swing-hunt",
      "Swing enable hunt — Pass77 no preferN WR≥55% new TF enable",
    ),
  );

  // —— Pass78 RSI9 champ fine + consol/double hunt + P77 leftovers (2026-12-06) ——
  out.push(
    yt(
      "rsi_reversal",
      { period: 9, oversold: 27, overbought: 76 },
      "web:RSI9-champ",
      "RSI9 27/76 — Pass78 1m score-hint vs RSI7 but ret regresses; kept RSI7",
    ),
    yt(
      "rsi_reversal",
      { period: 9, oversold: 26, overbought: 78 },
      "web:RSI9-champ",
      "RSI9 26/78 — Pass78 5m near-miss vs 26/77 (score mild, ret↓)",
    ),
    yt(
      "consol_break",
      { window: 10, maxRangeAtr: 1.5, atrPeriod: 14 },
      "web:consol",
      "Consol denser — Pass78 no preferN WR≥55% new TF enable (1m weak ret)",
    ),
    yt(
      "double_bottom_break",
      {
        lookback: 60,
        minSeparation: 5,
        maxSeparation: 30,
        troughTolerancePct: 0.005,
        necklineBufferAtr: 0.15,
        atrPeriod: 14,
      },
      "web:double",
      "Double W/M enable hunt — Pass78 no preferN WR≥55% new TF enable",
    ),
  );

  return dedupe(out);
}



