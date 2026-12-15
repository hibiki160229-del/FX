/**
 * Broker order placement — MT5 intent enqueue path (hard-off by default).
 * While AUTO_TRADE_HARD_OFF is true, every call refuses and no intent is written.
 * When later enabled with EXECUTION_BACKEND=mt5_bridge, place_market intents
 * are queued for the Windows/VPS Python bridge (no direct broker HTTP).
 */

import {
  autoTradeBlockReasonJa,
  isAutoTradeEnabled,
  isDemoBrokerConfigured,
  isLiveBrokerConfigured,
} from "./config";
import { executionBackend, isMt5BridgeTokenConfigured } from "./mt5-config";
import {
  enqueuePlaceMarketIntent,
  type Mt5TradeIntent,
} from "./mt5-intents";
import type { BrokerAccountMode } from "./mode";

export type LiveOrderRequest = {
  instrument: string;
  units: number;
  side: "buy" | "sell";
  takeProfit?: number;
  stopLoss?: number;
  /** Optional MT5 volume override (lots). Default from MT5_DEFAULT_VOLUME. */
  volume?: number;
  /** Optional: which mode the caller intends; ignored while hard-off. */
  mode?: BrokerAccountMode;
};

export type LiveOrderRefuse = {
  ok: false;
  refused: true;
  code:
    | "auto_trade_hard_off"
    | "auto_trade_disabled"
    | "missing_live_secrets"
    | "missing_demo_secrets"
    | "missing_mt5_bridge_token"
    | "rest_path_unimplemented";
  messageJa: string;
};

export type LiveOrderQueued = {
  ok: true;
  queued: true;
  intent: Mt5TradeIntent;
  messageJa: string;
};

export type LiveOrderResult = LiveOrderRefuse | LiveOrderQueued;

/**
 * Gate + optional MT5 intent enqueue. No OANDA REST order HTTP.
 * Hard-off → refuse without writing intents.
 */
export async function placeLiveMarketOrder(
  req: LiveOrderRequest,
): Promise<LiveOrderResult> {
  const mode = req.mode ?? "demo";

  if (!isAutoTradeEnabled()) {
    return {
      ok: false,
      refused: true,
      code: "auto_trade_hard_off",
      messageJa: autoTradeBlockReasonJa(),
    };
  }

  if (executionBackend() === "oanda_rest") {
    if (mode === "live" && !isLiveBrokerConfigured()) {
      return {
        ok: false,
        refused: true,
        code: "missing_live_secrets",
        messageJa: autoTradeBlockReasonJa(),
      };
    }
    if (mode === "demo" && !isDemoBrokerConfigured()) {
      return {
        ok: false,
        refused: true,
        code: "missing_demo_secrets",
        messageJa: autoTradeBlockReasonJa(),
      };
    }
    return {
      ok: false,
      refused: true,
      code: "rest_path_unimplemented",
      messageJa:
        "OANDA REST 発注は未実装です。MT5 ブリッジ経路を使ってください。",
    };
  }

  if (!isMt5BridgeTokenConfigured()) {
    return {
      ok: false,
      refused: true,
      code: "missing_mt5_bridge_token",
      messageJa:
        "MT5_BRIDGE_TOKEN が未設定です。App Secrets に追加してください。",
    };
  }

  const symbol = req.instrument.replace(/_/g, "").toUpperCase() || "USDJPY";
  const intent = await enqueuePlaceMarketIntent({
    side: req.side,
    symbol,
    volume: req.volume,
    takeProfit: req.takeProfit,
    stopLoss: req.stopLoss,
  });

  return {
    ok: true,
    queued: true,
    intent,
    messageJa: "MT5 ブリッジ向けに注文インテントをキューしました。",
  };
}

/** True only when hard-off is lifted and MT5 bridge token is present. */
export function canPlaceLiveOrders(): boolean {
  return isAutoTradeEnabled() && isMt5BridgeTokenConfigured();
}
