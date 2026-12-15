import { PRICING_RATE_LIMIT } from "@/lib/analysis/loop-config";
import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  AUTO_TRADE_HARD_OFF,
  isAutoTradeEnabled,
  maskMt5Login,
  recordMt5Heartbeat,
  requireMt5BridgeToken,
} from "@/lib/broker";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Body = {
  bridgeVersion?: string;
  mt5Login?: string;
  mt5Server?: string;
  connected?: boolean;
  noteJa?: string;
};

/**
 * Bridge heartbeat — proves Windows/VPS agent is alive.
 * Does not place orders.
 */
export async function POST(request: Request) {
  const auth = requireMt5BridgeToken(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: "unauthorized", reason: auth.reason },
      { status: 401 },
    );
  }

  const key = `mt5-hb:${clientKeyFromRequest(request)}`;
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

  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }

  const loginRaw = body.mt5Login?.trim() ?? "";
  const state = await recordMt5Heartbeat({
    bridgeVersion: body.bridgeVersion?.trim() || null,
    mt5LoginMasked: loginRaw ? maskMt5Login(loginRaw) : null,
    mt5Server: body.mt5Server?.trim() || null,
    connected: body.connected !== false,
    noteJa: body.noteJa?.trim() || null,
  });

  return NextResponse.json({
    ok: true,
    autoTradeHardOff: AUTO_TRADE_HARD_OFF,
    autoTradeEnabled: isAutoTradeEnabled(),
    executeOrders: !(AUTO_TRADE_HARD_OFF || !isAutoTradeEnabled()),
    state,
  });
}
