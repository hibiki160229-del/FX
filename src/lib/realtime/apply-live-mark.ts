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

const g = globalThis as typeof globalThis & {
  __enmyakuFormingBars?: Map<string, OhlcvBar>;
};

function formingMap(): Map<string, OhlcvBar> {
  if (!g.__enmyakuFormingBars) g.__enmyakuFormingBars = new Map();
  return g.__enmyakuFormingBars;
}

/**
 * Open desk accumulates OHLC on the forming candle across many SSE mids.
 * Closed-app densify only samples mid ~every 30s and would otherwise rebuild a
 * flat o=h=l=c synthetic each tick (chartConfirms stays false). Persist the
 * forming bucket in-process so high/low expand across keepalive densify rounds.
 */
export function accumulateFormingBar(
  cleaned: OhlcvBar[],
  quote: LiveQuote,
  barSeconds: number,
  intervalKey: string,
): OhlcvBar[] {
  const mid = quote.mid;
  if (!Number.isFinite(mid) || mid <= 0) return cleaned;

  const timeSec = Math.floor(quote.time / 1000);
  const bucket = Math.floor(timeSec / barSeconds) * barSeconds;
  const closed = cleaned.filter((b) => b.time < bucket);
  const yahooBucket = cleaned.find((b) => b.time === bucket) ?? null;
  const map = formingMap();
  const prev = map.get(intervalKey);

  let forming: OhlcvBar;
  if (prev && prev.time === bucket) {
    forming = {
      ...prev,
      high: Math.max(prev.high, mid, yahooBucket?.high ?? mid),
      low: Math.min(prev.low, mid, yahooBucket?.low ?? mid),
      close: mid,
      volume: Math.max(prev.volume, yahooBucket?.volume ?? 0),
    };
  } else if (yahooBucket) {
    forming = {
      ...yahooBucket,
      high: Math.max(yahooBucket.high, mid),
      low: Math.min(yahooBucket.low, mid),
      close: mid,
    };
  } else {
    forming = {
      time: bucket,
      open: mid,
      high: mid,
      low: mid,
      close: mid,
      volume: 0,
    };
  }

  map.set(intervalKey, forming);
  return [...closed, forming];
}

/**
 * Open-desk parity for closed-app eval/fire:
 * strip Yahoo stubs, then accumulate live mid onto the forming bucket.
 * `intervalKey` scopes the in-process forming candle (e.g. "1m", "15m").
 */
export function barsForLiveEval(
  bars: OhlcvBar[],
  quote: LiveQuote | null | undefined,
  barSeconds = 60,
  intervalKey = "1m",
): OhlcvBar[] {
  const cleaned = stripNonBucketTrailing(bars, barSeconds);
  if (!quote) return cleaned;
  return accumulateFormingBar(cleaned, quote, barSeconds, intervalKey);
}
