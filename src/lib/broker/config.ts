/**
 * OANDA demo (Practice) + live (本口座) readiness — credentials + prefs.
 * Account mode (demo|live) selects which set is active for status / future
 * trading. Automatic order placement stays hard-off until a later change
 * deliberately removes the guard.
 *
 * @see https://developer.oanda.com/rest-live-v20/development-guide/
 */

import { LOT_JPY_NOTIONAL } from "@/lib/paper/broker";

export const LIVE_BROKER_ID = "oanda" as const;
export const LIVE_BROKER_LABEL_JA = "OANDA" as const;
export const LIVE_PAIR_LABEL = "USD/JPY" as const;
export const LIVE_INSTRUMENT = "USD_JPY" as const;

/** fxTrade Practice (デモ口座) REST */
export const OANDA_DEMO_API_HOST = "https://api-fxpractice.oanda.com";

/** fxTrade Practice (デモ口座) streaming */
export const OANDA_DEMO_STREAM_HOST = "https://stream-fxpractice.oanda.com";

/** fxTrade live (本口座) REST */
export const OANDA_LIVE_API_HOST = "https://api-fxtrade.oanda.com";

/** fxTrade live streaming */
export const OANDA_LIVE_STREAM_HOST = "https://stream-fxtrade.oanda.com";

/**
 * Trading budget target (JPY). Preference ≈ ¥200,000.
 * Optional override via LIVE_BUDGET_JPY (non-secret).
 */
export const DEFAULT_LIVE_BUDGET_JPY = 200_000;

/**
 * App 1-lot notional for PnL / future sizing — aligns with LOT_JPY_NOTIONAL (¥30,000).
 * Optional override via LIVE_LOT_JPY (non-secret).
 */
export const DEFAULT_LIVE_LOT_JPY = LOT_JPY_NOTIONAL;

/**
 * Hard off for this settings path. Even if AUTO_TRADE_ENABLED=1 is bound,
 * order helpers refuse until this flag is flipped in a dedicated auto-trade PR.
 */
export const AUTO_TRADE_HARD_OFF = true;

/**
 * Env secrets for デモ口座 / Practice (bind via Cursor App Secrets — never commit):
 * - OANDA_API_TOKEN — Personal Access Token from OANDA fxTrade Practice
 * - OANDA_ACCOUNT_ID — practice account id (e.g. 101-001-…)
 */
export function getDemoOandaCredentials(): {
  token: string;
  accountId: string;
} | null {
  const token = process.env.OANDA_API_TOKEN?.trim();
  const accountId = process.env.OANDA_ACCOUNT_ID?.trim();
  if (!token || !accountId) return null;
  return { token, accountId };
}

export function isDemoBrokerConfigured(): boolean {
  return getDemoOandaCredentials() != null;
}

/**
 * Env secrets for 本口座 (bind via Cursor App Secrets — never commit values):
 * - OANDA_LIVE_API_TOKEN — Personal Access Token from OANDA fxTrade live
 * - OANDA_LIVE_ACCOUNT_ID — live account id (e.g. 001-001-…)
 *
 * Practice/demo ticks keep using OANDA_API_TOKEN / OANDA_ACCOUNT_ID separately.
 */
export function getLiveOandaCredentials(): {
  token: string;
  accountId: string;
} | null {
  const token = process.env.OANDA_LIVE_API_TOKEN?.trim();
  const accountId = process.env.OANDA_LIVE_ACCOUNT_ID?.trim();
  if (!token || !accountId) return null;
  return { token, accountId };
}

export function isLiveBrokerConfigured(): boolean {
  return getLiveOandaCredentials() != null;
}

export function liveBudgetJpy(): number {
  const raw = process.env.LIVE_BUDGET_JPY?.trim();
  if (raw) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }
  return DEFAULT_LIVE_BUDGET_JPY;
}

export function liveLotJpy(): number {
  const raw = process.env.LIVE_LOT_JPY?.trim();
  if (raw) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }
  return DEFAULT_LIVE_LOT_JPY;
}

/**
 * Auto-trade gate. Always false while AUTO_TRADE_HARD_OFF is true.
 * Future: require env AUTO_TRADE_ENABLED=1|true|on AND hard-off removed.
 */
export function isAutoTradeEnabled(): boolean {
  if (AUTO_TRADE_HARD_OFF) return false;
  const v = process.env.AUTO_TRADE_ENABLED?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "on" || v === "yes";
}

export function autoTradeBlockReasonJa(): string {
  if (AUTO_TRADE_HARD_OFF) {
    return "自動売買は準備中です。MT5ブリッジ接続設定のみ有効で、実注文はまだ出しません。";
  }
  if (!process.env.MT5_BRIDGE_TOKEN?.trim()) {
    return "MT5_BRIDGE_TOKEN が未設定です（Windows/VPS ブリッジ用）。";
  }
  return "AUTO_TRADE_ENABLED がオフです。";
}

export function oandaLiveAuthHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "Accept-Datetime-Format": "UNIX",
  };
}

/** Alias — same Bearer headers for demo or live. */
export const oandaBrokerAuthHeaders = oandaLiveAuthHeaders;

/** Mask account id for UI / status JSON (never echo full id publicly). */
export function maskAccountId(accountId: string): string {
  const id = accountId.trim();
  if (id.length <= 6) return "***";
  return `${id.slice(0, 3)}…${id.slice(-3)}`;
}
