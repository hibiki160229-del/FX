import { evaluateSignals, getRuleSetForInterval } from "@/lib/signals";
import type { RuleId, SignalRuleSet } from "@/lib/signals";
import type { LiveQuote } from "@/lib/providers/types";
import {
  barsForLiveEval,
  intervalBarSeconds,
  stripNonBucketTrailing,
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

/**
 * Signals on the bar that just closed. A once-a-minute cron fires as the new
 * bar opens, when that bar is nearly empty. Entry stays at the live mark.
 */
export function evaluateClosedBarFire(opts: {
  bars: OhlcvBar[];
  quote: LiveQuote | null | undefined;
  interval: string;
  ruleSet?: SignalRuleSet;
  ruleBtLookup?: ReadonlyMap<RuleId, RuleBtSnapshot>;
  now?: number;
}): { hints: SignalHint[]; alerts: EntryAlert[] } {
  const none = { hints: [], alerts: [] };
  const now = opts.now ?? Date.now();
  const barSec = intervalBarSeconds(opts.interval);
  const all = stripNonBucketTrailing(opts.bars, barSec);
  let end = all.length;
  while (end > 0 && (all[end - 1].time + barSec) * 1000 > now) end -= 1;
  if (end < 40) return none;
  const closed = all.slice(0, end);
  const last = closed[closed.length - 1];
  // Only right after the close, so stale bars never fire.
  if (now - (last.time + barSec) * 1000 > 90_000) return none;
  const ruleSet = opts.ruleSet ?? getRuleSetForInterval(opts.interval);
  const hints = evaluateSignals(closed, ruleSet, { interval: opts.interval });
  const mark = opts.quote && opts.quote.mid > 0 ? opts.quote.mid : last.close;
  const alerts = buildEntryAlerts(hints, closed, mark, { ruleBtLookup: opts.ruleBtLookup });
  return { hints, alerts };
}
