import { PRICING_RATE_LIMIT } from "@/lib/analysis/loop-config";
import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  AUTO_TRADE_HARD_OFF,
  claimQueuedIntents,
  isAutoTradeEnabled,
  requireMt5BridgeToken,
} from "@/lib/broker";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Bridge poll: claim queued MT5 intents.
 * Auth: Bearer MT5_BRIDGE_TOKEN. Never enables auto-trade.
 * While hard-off, returns empty intents (even if any were somehow queued).
 */
export async function GET(request: Request) {
  const auth = requireMt5BridgeToken(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: "unauthorized", reason: auth.reason },
      { status: 401 },
    );
  }

  const key = `mt5-intents:${clientKeyFromRequest(request)}`;
  const rl = takeRateLimit(
    key,
    PRICING_RATE_LIMIT.limit,
    PRICING_RATE_LIMIT.windowMs,
  );
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: "リクエストが多すぎます。しばらくしてから再試行してください。",
        retryAfterMs: rl.retryAfterMs,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000) || 1),
        },
      },
    );
  }

  const url = new URL(request.url);
  const limitRaw = Number(url.searchParams.get("limit") ?? "10");
  const limit = Number.isFinite(limitRaw) ? limitRaw : 10;

  const hardOff = AUTO_TRADE_HARD_OFF || !isAutoTradeEnabled();
  const intents = hardOff ? [] : await claimQueuedIntents(limit);

  return NextResponse.json({
    ok: true,
    autoTradeHardOff: AUTO_TRADE_HARD_OFF,
    autoTradeEnabled: isAutoTradeEnabled(),
    /** Bridge must refuse to place when true. */
    executeOrders: !hardOff,
    intents,
    polledAt: Date.now(),
  });
}
