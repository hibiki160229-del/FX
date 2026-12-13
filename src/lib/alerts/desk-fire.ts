import { evaluateSignals, getRuleSetForInterval } from "@/lib/signals";
import type { RuleId, SignalRuleSet } from "@/lib/signals";
import type { LiveQuote } from "@/lib/providers/types";
import {
  barsForLiveEval,
  intervalBarSeconds,
} from "@/lib/realtime/apply-live-mark";
import { DESK_OHLCV_INTERVAL } from "@/lib/realtime/config";
import type { OhlcvBar, SignalHint } from "@/lib/types";
import { buildEntryAlerts } from "./entry";
import type { RuleBtSnapshot } from "./opposite";
import type { EntryAlert } from "./types";

/**
 * Shared open-desk ↔ closed-keepalive entry fire.
 *
 * Open path used to be: EntryAlerts → localStorage only (POST /api/signals/notice
 * was admin-gated so server never saw announces). Closed path used a divergent
 * OHLCV/confirm pipeline. Both sides now call this helper so hints/alerts/mark
 * are computed the same way; closed then writes server notices + floating.
 */
export type DeskFireResult = {
  interval: string;
  hints: SignalHint[];
  alerts: EntryAlert[];
  bars: OhlcvBar[];
  mark: number;
  tipRange: number;
  tipFlat: boolean;
  /** True when alerts exist but tip-only confirm would have failed. */
  usedClosedBarConfirm: boolean;
};

export function evaluateDeskEntryFire(opts: {
  bars: OhlcvBar[];
  quote: LiveQuote | null | undefined;
  interval?: string;
  ruleSet?: SignalRuleSet;
  mark?: number;
  /** Latest analysis BT table — opposite-side pick uses WR → return → score. */
  ruleBtLookup?: ReadonlyMap<RuleId, RuleBtSnapshot>;
}): DeskFireResult {
  const interval = opts.interval ?? DESK_OHLCV_INTERVAL;
  const barSec = intervalBarSeconds(interval);
  const bars = barsForLiveEval(opts.bars, opts.quote, barSec, interval);
  const ruleSet = opts.ruleSet ?? getRuleSetForInterval(interval);
  const hints = evaluateSignals(bars, ruleSet, { interval });
  const mark =
    opts.mark != null && Number.isFinite(opts.mark) && opts.mark > 0
      ? opts.mark
      : opts.quote && Number.isFinite(opts.quote.mid) && opts.quote.mid > 0
        ? opts.quote.mid
        : (bars[bars.length - 1]?.close ?? 0);

  const tip = bars[bars.length - 1];
  const tipRange = tip ? tip.high - tip.low : 0;
  const tipFlat = !tip || tipRange < 1e-9;
  const ruleBtLookup = opts.ruleBtLookup;

  const tipOnly = buildEntryAlerts(hints, bars, mark, {
    allowClosedBarConfirm: false,
    ruleBtLookup,
  });
  const alerts = buildEntryAlerts(hints, bars, mark, {
    allowClosedBarConfirm: true,
    ruleBtLookup,
  });

  return {
    interval,
    hints,
    alerts,
    bars,
    mark,
    tipRange,
    tipFlat,
    usedClosedBarConfirm: alerts.length > 0 && tipOnly.length === 0,
  };
}
