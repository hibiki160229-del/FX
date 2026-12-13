import type { RuleId } from "@/lib/signals";

/**
 * Map live hint / EntryAlert signalIds → RuleId for BT metric lookup.
 * Hint ids may carry `@interval` (multi-TF); strip before match.
 */
const HINT_TO_RULE: Record<string, RuleId> = {
  "ma-golden": "ma_cross",
  "ma-death": "ma_cross",
  "ema-bull": "ema_cross",
  "ema-bear": "ema_cross",
  "rsi-oversold": "rsi_reversal",
  "rsi-overbought": "rsi_reversal",
  "macd-bull": "macd_hist_flip",
  "macd-bear": "macd_hist_flip",
  "bb-lower": "bb_touch",
  "bb-upper": "bb_touch",
  "ma-bounce-long": "ma_bounce",
  "ma-bounce-short": "ma_bounce",
  "swing-break-long": "swing_break",
  "swing-break-short": "swing_break",
  "consol-break-long": "consol_break",
  "consol-break-short": "consol_break",
  "inside-bar-long": "inside_bar_break",
  "inside-bar-short": "inside_bar_break",
  "bb-squeeze-long": "bb_squeeze_break",
  "bb-squeeze-short": "bb_squeeze_break",
  "false-break-long": "false_break",
  "false-break-short": "false_break",
  "double-bottom-break": "double_bottom_break",
  "double-top-break": "double_top_break",
};

/** Strip `@5m` / `@1h` etc. from multi-TF hint ids. */
export function baseSignalId(signalId: string): string {
  const at = signalId.indexOf("@");
  return at >= 0 ? signalId.slice(0, at) : signalId;
}

export function ruleIdFromSignalId(signalId: string): RuleId | null {
  return HINT_TO_RULE[baseSignalId(signalId)] ?? null;
}
