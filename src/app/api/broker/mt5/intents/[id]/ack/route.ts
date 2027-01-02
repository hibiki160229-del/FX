import { PRICING_RATE_LIMIT } from "@/lib/analysis/loop-config";
import {
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import { ackIntent, AUTO_TRADE_HARD_OFF, isAutoTradeEnabled, requireMt5BridgeToken } from "@/lib/broker";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Body = {
  ok?: boolean;
  mt5OrderId?: string | null;
  bridgeNote?: string | null;
};

/**
 * Bridge ack/fail for a claimed intent.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireMt5BridgeToken(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: "unauthorized", reason: auth.reason },
      { status: 401 },
    );
  }

  const key = `mt5-ack:bridge`;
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

  if (AUTO_TRADE_HARD_OFF || !isAutoTradeEnabled()) {
    return NextResponse.json({ error: "auto_trade_off" }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id?.trim()) {
    return NextResponse.json(
      { error: "missing_id", messageJa: "インテント ID が必要です。" },
      { status: 400 },
    );
  }

  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }

  const intent = await ackIntent(id.trim(), {
    ok: body.ok === true,
    mt5OrderId: body.mt5OrderId ?? null,
    bridgeNote: body.bridgeNote ?? null,
  });

  if (!intent) {
    return NextResponse.json(
      {
        error: "not_found",
        messageJa: "対象インテントが見つからないか、既に確定済みです。",
      },
      { status: 404 },
    );
  }

  return NextResponse.json({ ok: true, intent });
}
