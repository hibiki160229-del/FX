import type { OhlcvBar } from "@/lib/types";
import type { LiveQuote } from "@/lib/providers/types";

/** Bar length in seconds for common OHLCV interval labels. */
export function intervalBarSeconds(interval: string): number {
  const m = /^(\d+)(m|h|d)$/i.exec(interval.trim());
  if (!m) return 60;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return 60;
  const unit = m[2].toLowerCase();
  if (unit === "h") return n * 3600;
  if (unit === "d") return n * 86400;
  return n * 60;
}

/**
 * Yahoo (and some feeds) append a non-bucket wall-clock stub for the
 * in-progress trade — often flat o=h=l=c. That stub breaks chartConfirms
 * and prevents applyLiveMark from attaching to the real current bucket.
 * Drop trailing bars whose `time` is not on an interval boundary.
 */
export function stripNonBucketTrailing(
  bars: OhlcvBar[],
  barSeconds = 60,
): OhlcvBar[] {
  if (bars.length === 0 || barSeconds <= 0) return bars;
  let end = bars.length;
  while (end > 0 && bars[end - 1].time % barSeconds !== 0) {
    end -= 1;
  }
  return end === bars.length ? bars : bars.slice(0, end);
}

/**
 * Overlay a live mid onto the bar series for signal / alert evaluation.
 * - Same minute → update last bar OHLC extremes + close
 * - New minute → append a synthetic 1m bar starting at mid
 */
export function applyLiveMark(
  bars: OhlcvBar[],
  quote: LiveQuote,
  barSeconds = 60,
): OhlcvBar[] {
  if (bars.length === 0) return bars;
  const mid = quote.mid;
  if (!Number.isFinite(mid) || mid <= 0) return bars;

  const timeSec = Math.floor(quote.time / 1000);
  const bucket = Math.floor(timeSec / barSeconds) * barSeconds;
  const last = bars[bars.length - 1];

  if (last.time === bucket) {
    const next: OhlcvBar = {
      ...last,
      high: Math.max(last.high, mid),
      low: Math.min(last.low, mid),
      close: mid,
    };
    return [...bars.slice(0, -1), next];
  }

  if (bucket > last.time) {
    const synthetic: OhlcvBar = {
      time: bucket,
      open: mid,
      high: mid,
      low: mid,
      close: mid,
      volume: 0,
    };
    return [...bars, synthetic];
  }

  // Quote older than last bar — still nudge close for mark display
  const next: OhlcvBar = {
    ...last,
    high: Math.max(last.high, mid),
    low: Math.min(last.low, mid),
    close: mid,
  };
  return [...bars.slice(0, -1), next];
}

/**
 * Open-desk parity: strip Yahoo stubs, then paint live mid for eval/fire.
 * When quote is missing, still strip stubs so chartConfirms sees closed bars.
 */
export function barsForLiveEval(
  bars: OhlcvBar[],
  quote: LiveQuote | null | undefined,
  barSeconds = 60,
): OhlcvBar[] {
  const cleaned = stripNonBucketTrailing(bars, barSeconds);
  if (!quote) return cleaned;
  return applyLiveMark(cleaned, quote, barSeconds);
}
