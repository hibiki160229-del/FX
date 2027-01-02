/**
 * OANDA JP MT5 standard API path (Tokyo TY3) via a bridge running with MT5 on Windows.
 * Cloud app never talks to MetaTrader5 directly — Windows MT5 + bridge does.
 *
 * @see https://www.oanda.jp/platform/api
 */

export const MT5_EXECUTION_BACKEND = "mt5_bridge" as const;
export const MT5_SYMBOL_USDJPY = "USDJPY" as const;
export const DEFAULT_MT5_SERVER_LABEL = "OANDA-Japan MT5 Live" as const;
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

export function maskMt5Login(login: string): string {
  const id = login.trim();
  if (id.length <= 4) return "***";
  return `${id.slice(0, 2)}…${id.slice(-2)}`;
}
