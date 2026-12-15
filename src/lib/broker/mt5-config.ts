/**
 * OANDA JP MT5 standard API path (Tokyo TY3) via local/VPS Python bridge.
 * Cloud app never talks to MetaTrader5 directly — Windows MT5 + bridge does.
 *
 * @see https://www.oanda.jp/platform/api
 */

import { timingSafeEqual } from "node:crypto";

export const MT5_EXECUTION_BACKEND = "mt5_bridge" as const;
export const MT5_SYMBOL_USDJPY = "USDJPY" as const;
export const DEFAULT_MT5_SERVER_LABEL = "OANDA-Japan-TY3" as const;
/** OANDA JP standard min often 0.01 lot (= 1,000 currency). */
export const DEFAULT_MT5_VOLUME = 0.01;

export function mt5ServerLabel(): string {
  const raw = process.env.MT5_SERVER_LABEL?.trim();
  return raw || DEFAULT_MT5_SERVER_LABEL;
}

export function mt5DefaultVolume(): number {
  const raw = process.env.MT5_DEFAULT_VOLUME?.trim();
  if (raw) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return DEFAULT_MT5_VOLUME;
}

/** Prefer MT5 bridge for live auto-trade; REST remains optional later. */
export function executionBackend(): "mt5_bridge" | "oanda_rest" {
  const v = process.env.EXECUTION_BACKEND?.trim().toLowerCase();
  if (v === "oanda_rest" || v === "rest") return "oanda_rest";
  return MT5_EXECUTION_BACKEND;
}

export function getMt5BridgeToken(): string | null {
  const t = process.env.MT5_BRIDGE_TOKEN?.trim();
  return t || null;
}

export function isMt5BridgeTokenConfigured(): boolean {
  return getMt5BridgeToken() != null;
}

function safeEqualString(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/**
 * Auth for bridge poll / heartbeat / ack.
 * Accepts Authorization: Bearer <MT5_BRIDGE_TOKEN> or x-mt5-bridge-token.
 */
export function requireMt5BridgeToken(req: Request): {
  ok: boolean;
  reason?: string;
} {
  const secret = getMt5BridgeToken();
  if (!secret) {
    return { ok: false, reason: "bridge_token_not_configured" };
  }
  const bearer = req.headers.get("authorization");
  let presented = "";
  if (bearer?.toLowerCase().startsWith("bearer ")) {
    presented = bearer.slice(7).trim();
  } else {
    presented = req.headers.get("x-mt5-bridge-token")?.trim() ?? "";
  }
  if (!presented) {
    return { ok: false, reason: "missing_bridge_token" };
  }
  if (!safeEqualString(presented, secret)) {
    return { ok: false, reason: "invalid_bridge_token" };
  }
  return { ok: true };
}

export function maskMt5Login(login: string): string {
  const id = login.trim();
  if (id.length <= 4) return "***";
  return `${id.slice(0, 2)}…${id.slice(-2)}`;
}
