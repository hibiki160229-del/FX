/**
 * Desk feed epoch: 2026-11-30 00:00 Asia/Tokyo inclusive
 * (= 2026-11-29T15:00:00.000Z). 11/29 and earlier are dropped from
 * お知らせ and 固定仮損益 lists/totals — panels themselves stay mounted.
 */
export const NOTICE_FEED_FROM_MS = Date.parse("2026-11-30T00:00:00+09:00");

/** Alias kept for Fixed PnL call sites. */
export const FIXED_PNL_FROM_MS = NOTICE_FEED_FROM_MS;

/** Collapsed お知らせ window: last 1 hour (＋ expands full history). */
export const NOTICE_RECENT_WINDOW_MS = 60 * 60 * 1000;

export function isOnOrAfterNoticeCutoff(whenMs: number): boolean {
  return Number.isFinite(whenMs) && whenMs >= NOTICE_FEED_FROM_MS;
}

export function filterNoticesFromCutoff<T extends { receivedAt: number }>(
  items: T[],
): T[] {
  return items.filter((n) => isOnOrAfterNoticeCutoff(n.receivedAt));
}

/** Cutoff-filtered notices within the last `windowMs` (default 1h). */
export function filterNoticesRecent<T extends { receivedAt: number }>(
  items: T[],
  nowMs: number = Date.now(),
  windowMs: number = NOTICE_RECENT_WINDOW_MS,
): T[] {
  const since = nowMs - windowMs;
  return filterNoticesFromCutoff(items).filter((n) => n.receivedAt >= since);
}
