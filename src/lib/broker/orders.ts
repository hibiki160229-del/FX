/**
 * Live order placement — intentionally disabled.
 * Settings / credential path only; real auto-trading comes later (FX-3).
 */

import {
  autoTradeBlockReasonJa,
  isAutoTradeEnabled,
  isLiveBrokerConfigured,
} from "./config";

export type LiveOrderRequest = {
  instrument: string;
  units: number;
  side: "buy" | "sell";
  takeProfit?: number;
  stopLoss?: number;
};

export type LiveOrderRefuse = {
  ok: false;
  refused: true;
  code:
    | "auto_trade_hard_off"
    | "auto_trade_disabled"
    | "missing_live_secrets";
  messageJa: string;
};

/**
 * Refuse every live market order. No HTTP is sent to the broker.
 * Call sites for future auto-trade must go through this gate.
 */
export function placeLiveMarketOrder(
  req: LiveOrderRequest,
): LiveOrderRefuse {
  void req;
  if (!isLiveBrokerConfigured()) {
    return {
      ok: false,
      refused: true,
      code: "missing_live_secrets",
      messageJa: autoTradeBlockReasonJa(),
    };
  }
  if (!isAutoTradeEnabled()) {
    return {
      ok: false,
      refused: true,
      code: "auto_trade_hard_off",
      messageJa: autoTradeBlockReasonJa(),
    };
  }
  // Defense in depth: even if hard-off is later lifted and env is on,
  // this PR ships no order HTTP client. Keep refusing.
  return {
    ok: false,
    refused: true,
    code: "auto_trade_disabled",
    messageJa:
      "自動発注クライアントは未実装です。本口座の接続準備のみ完了しています。",
  };
}

/** True only when a future implementation may send orders. Always false today. */
export function canPlaceLiveOrders(): boolean {
  return false;
}
