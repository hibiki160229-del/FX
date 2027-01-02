import { PRICING_RATE_LIMIT } from "@/lib/analysis/loop-config";
import {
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

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Bridge heartbeat — proves Windows/VPS agent is alive.
 * Does not place orders.
 */
export async function POST(request: Request) {
  const auth = await requireMt5BridgeToken(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: "unauthorized", reason: auth.reason },
      { status: 401 },
    );
  }

  const key = `mt5-hb:bridge`;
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

  const raw = await request.text();
  if (raw.length > 4000) return NextResponse.json({ error: "too_large" }, { status: 413 });
  let body: Record<string, unknown> = {};
  try {
    body = (JSON.parse(raw) as Record<string, unknown> | null) ?? {};
  } catch {
    body = {};
  }

  const loginRaw = text(body.mt5Login, 32);
  const state = await recordMt5Heartbeat({
    bridgeVersion: text(body.bridgeVersion, 32) || null,
    mt5LoginMasked: loginRaw ? maskMt5Login(loginRaw) : null,
    mt5Server: text(body.mt5Server, 80) || null,
    connected: body.connected !== false,
    // Free text from older bridges carried the full account number.
    noteJa: "",
  });

  return NextResponse.json({
    ok: true,
    autoTradeHardOff: AUTO_TRADE_HARD_OFF,
    autoTradeEnabled: isAutoTradeEnabled(),
    executeOrders: !(AUTO_TRADE_HARD_OFF || !isAutoTradeEnabled()),
    state,
  });
}
