/** Always-on analysis loop defaults (heavy rule discovery). */

/**
 * Background re-run interval (server scheduler + client keepalive).
 * Near-realtime v1: 5 min — feasible on serverless/host; desk signals
 * refresh separately every DESK_POLL_MS via OHLCV poll.
 */
export const ANALYSIS_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

/** Shortest gap between forced / manual re-runs. */
export const ANALYSIS_MIN_GAP_MS = 60 * 1000; // 1 minute

/** Analyze POST: max requests per client per window. */
export const ANALYZE_RATE_LIMIT = { limit: 3, windowMs: 60_000 };

/**
 * OHLCV GET: max requests per client per window (desk polls ~2/min).
 * Keep moderately tight — each miss can hit Twelve Data / Yahoo.
 */
export const OHLCV_RATE_LIMIT = { limit: 90, windowMs: 60_000 };

/**
 * Live pricing GET (REST fallback when SSE is down).
 * Sized for owner phone+PC at LIVE_POLL_MS≈5s (~12/min each) with headroom;
 * still blocks naive flood (≫3 devices / sub-second hammering).
 */
export const PRICING_RATE_LIMIT = { limit: 120, windowMs: 60_000 };

/** Tick / status keepalive: max per client per window. */
export const TICK_RATE_LIMIT = { limit: 30, windowMs: 60_000 };

/** Client status poll while desk is open (rules / loop snapshot). */
export const ANALYSIS_STATUS_POLL_MS = 30_000;

/**
 * Client analysis/tick keepalive while desk is open.
 * Match ANALYSIS_INTERVAL_MS (~5 min) — open-desk OHLCV / recent sync already
 * densify notices + PnL; hammering tick every ~45s burned rate limit without
 * making closed-app state show any sooner.
 */
export const ANALYSIS_KEEPALIVE_MS = ANALYSIS_INTERVAL_MS;

/** Scheduler wake interval (checks due; actual run uses ANALYSIS_INTERVAL_MS). */
export const ANALYSIS_SCHEDULER_CHECK_MS = 30_000;

/** Rule discovery still uses hourly history for stable backtests. */
export const DEFAULT_ANALYSIS_RANGE = "3mo";
export const DEFAULT_ANALYSIS_INTERVAL = "1h";
export const DEFAULT_MAX_CANDIDATES = 120;
