import type { LiveQuote } from "@/lib/providers/types";
import type { OhlcvBar } from "@/lib/types";
import { intervalBarSeconds } from "./apply-live-mark";

/** A quote older than this cannot start a new signal. */
export const QUOTE_MAX_AGE_MS = 5 * 60_000;
/** Slack for feeds that skip quiet minutes. */
const BAR_GRACE_MS = 20 * 60_000;

export type MarketState = "open" | "closed" | "stale";

const ny = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  hourCycle: "h23",
});

/** FX trades from Sunday 17:00 to Friday 17:00 New York time, except New Year's Day. */
export function isFxMarketOpen(ms: number): boolean {
  const p: Record<string, string> = {};
  for (const part of ny.formatToParts(ms)) p[part.type] = part.value;
  const hour = Number(p.hour);
  const md = `${p.month}/${p.day}`;
  if ((md === "12/31" && hour >= 17) || (md === "1/1" && hour < 17)) return false;
  if (p.weekday === "Sat") return false;
  if (p.weekday === "Fri") return hour < 17;
  if (p.weekday === "Sun") return hour >= 17;
  return true;
}

export function marketState(quote: Pick<LiveQuote, "time"> | null | undefined, now = Date.now()): MarketState {
  if (!isFxMarketOpen(now)) return "closed";
  if (!quote || !Number.isFinite(quote.time)) return "stale";
  return now - quote.time > QUOTE_MAX_AGE_MS ? "stale" : "open";
}

/** True while the bar that opened at `timeSec` is recent enough to act on. */
export function isBarFresh(timeSec: number, interval: string, now = Date.now()): boolean {
  const span = intervalBarSeconds(interval) * 1000;
  const start = timeSec * 1000;
  return Number.isFinite(start) && now - (start + span) <= Math.max(BAR_GRACE_MS, span) && start - now <= BAR_GRACE_MS;
}

/** Gate for every path that creates entry signals. */
export function canFireSignals(
  quote: Pick<LiveQuote, "time"> | null | undefined,
  bars: readonly OhlcvBar[],
  interval: string,
  now = Date.now(),
): boolean {
  const last = bars[bars.length - 1];
  return marketState(quote, now) === "open" && last != null && isBarFresh(last.time, interval, now);
}

/** Interval carried in a signal id such as `bb-upper@15m`. */
export function signalInterval(ids: readonly string[], fallback: string): string {
  for (const id of ids) {
    const m = /@(\d+[mhd])\b/i.exec(id);
    if (m) return m[1];
  }
  return fallback;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const isFlat = (b: OhlcvBar) => b.high === b.low;

/**
 * Rounds away float noise and removes filler: a long run of identical flat
 * bars, or flat bars stamped while the market is closed. Short quiet runs stay.
 */
export function cleanBars(bars: OhlcvBar[], interval: string): OhlcvBar[] {
  const out = bars.map((b) => ({ ...b, open: round(b.open), high: round(b.high), low: round(b.low), close: round(b.close) }));
  if (intervalBarSeconds(interval) >= 86_400) return out;
  const kept: OhlcvBar[] = [];
  for (let i = 0; i < out.length; ) {
    let j = i + 1;
    if (isFlat(out[i])) {
      while (j < out.length && isFlat(out[j]) && out[j].close === out[i].close) j++;
      const filler = j - i >= 3 && out[j - 1].time - out[i].time >= 30 * 60;
      if (!filler) for (let k = i; k < j; k++) if (isFxMarketOpen(out[k].time * 1000)) kept.push(out[k]);
    } else kept.push(out[i]);
    i = j;
  }
  return kept;
}
