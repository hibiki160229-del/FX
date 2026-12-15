/**
 * Near-realtime desk defaults.
 * Primary live mark: Yahoo Finance quote poll (zero secrets).
 * Optional: OANDA practice tick stream when secrets are present.
 * OHLCV: Twelve Data when TWELVE_DATA_API_KEY is set (longer 1m via paging);
 * Yahoo remains zero-secret fallback (1m max ≈ 7d).
 */

/** Client chart / signal OHLCV poll while the desk tab is visible. */
export const DESK_POLL_MS = 30_000; // 30s (within 15–60s)

/**
 * Client poll for /api/signals/recent (お知らせ / 固定仮損益 / シグナル仮損益).
 * Align with closed-app dense MTM (~15s) so server freezes show promptly
 * without waiting a full DESK_POLL_MS after keepalive upserts.
 */
export const DESK_RECENT_POLL_MS = 15_000;

/** Hidden-tab recent sync — still catch up without hammering the gate. */
export const DESK_RECENT_HIDDEN_POLL_MS = 60_000;

/** Pause OHLCV polling when the tab is hidden this long before the next tick. */
export const DESK_HIDDEN_POLL_MS = 120_000;

/** Live desk candle size / lookback (Twelve Data can go longer; Yahoo 1m ≈ 7d). */
export const DESK_OHLCV_RANGE = "5d";
export const DESK_OHLCV_INTERVAL = "1m";

/**
 * TFs for closed-app keepalive / multi-TF desk signals (floors unchanged).
 * Must include DESK_OHLCV_INTERVAL (1m): EntryAlerts on an open desk fire from
 * 1m chartConfirms + the 1m rule pack; omitting it made server ticks report
 * fired:0 while the open app still announced notices.
 */
export const SIGNAL_WATCH_TFS: ReadonlyArray<{
  interval: string;
  range: string;
}> = [
  { interval: DESK_OHLCV_INTERVAL, range: DESK_OHLCV_RANGE },
  { interval: "5m", range: "5d" },
  { interval: "15m", range: "60d" },
  { interval: "30m", range: "60d" },
  { interval: "1h", range: "60d" },
];

/** Client poll for /api/signals/multi (desk surfaces 5m/15m/30m/1h packs). */
export const MULTI_TF_SIGNAL_POLL_MS = 60_000;

/** Chart pane shows a recent window; signals still use the full poll payload. */
export const DESK_CHART_MAX_BARS = 720; // ~12h of 1m

/** Treat OHLCV mark as “live” if last server asOf is within this window. */
export const DESK_FRESH_MS = DESK_POLL_MS * 2;

/** Live quote age → still show as ライブ (Yahoo poll / optional OANDA). */
export const LIVE_FRESH_MS = 8_000;

/**
 * Client fallback poll to /api/pricing when SSE is unavailable.
 * 5s keeps marks within LIVE_FRESH_MS without burning the pricing budget
 * (2s × phone+PC was enough to trip the old 60/min ceiling).
 */
export const LIVE_POLL_MS = 5_000;

/** Hidden-tab pricing poll. */
export const LIVE_HIDDEN_POLL_MS = 15_000;

/** @deprecated Use LIVE_FRESH_MS */
export const OANDA_FRESH_MS = LIVE_FRESH_MS;
/** @deprecated Use LIVE_POLL_MS */
export const OANDA_POLL_MS = LIVE_POLL_MS;
/** @deprecated Use LIVE_HIDDEN_POLL_MS */
export const OANDA_HIDDEN_POLL_MS = LIVE_HIDDEN_POLL_MS;

/**
 * Server SSE Yahoo poll interval when OANDA stream is unused.
 * Align with client fallback; shared in-process quote cache absorbs duplicates.
 */
export const YAHOO_SSE_POLL_MS = 4_000;

/** Hero backdrop can stay coarser — atmosphere, not trading. */
export const HERO_OHLCV_RANGE = "1mo";
export const HERO_OHLCV_INTERVAL = "1h";

export const INTERVAL_LABEL_JA: Record<string, string> = {
  "1m": "1分足",
  "2m": "2分足",
  "5m": "5分足",
  "15m": "15分足",
  "30m": "30分足",
  "60m": "1時間足",
  "1h": "1時間足",
  "4h": "4時間足",
  "1d": "日足",
};

export function intervalLabelJa(interval: string): string {
  return INTERVAL_LABEL_JA[interval] ?? interval;
}
