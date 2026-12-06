/** Shared Yahoo/OANDA OHLCV query allowlists (analyze + /api/ohlcv). */

export const ALLOWED_OHLCV_RANGES = new Set([
  "1d",
  "5d",
  "7d",
  "8d",
  "60d",
  "1mo",
  "3mo",
  "6mo",
  "1y",
  "2y",
  "5y",
  "ytd",
  "max",
]);

export const ALLOWED_OHLCV_INTERVALS = new Set([
  "1m",
  "2m",
  "5m",
  "15m",
  "30m",
  "60m",
  "90m",
  "1h",
  "1d",
  "5d",
  "1wk",
  "1mo",
]);

export function sanitizeOhlcvRange(
  raw: string | null | undefined,
  fallback: string,
): string {
  if (typeof raw === "string" && ALLOWED_OHLCV_RANGES.has(raw)) return raw;
  return fallback;
}

export function sanitizeOhlcvInterval(
  raw: string | null | undefined,
  fallback: string,
): string {
  if (typeof raw === "string" && ALLOWED_OHLCV_INTERVALS.has(raw)) return raw;
  return fallback;
}
