import { PRICING_RATE_LIMIT } from "@/lib/analysis/loop-config";
import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  AUTO_TRADE_HARD_OFF,
  brokerModeJa,
  isBrokerAccountMode,
  loadBrokerAccountMode,
  probeLiveBrokerStatus,
  saveBrokerAccountMode,
} from "@/lib/broker";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PUT_LIMIT = 30;
const PUT_WINDOW_MS = 60_000;

/**
 * GET /api/broker/mode — durable demo|live selection (no probe).
 */
export async function GET(request: Request) {
  const auth = await requireDeskAccess(request);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  const key = `broker-mode-get:${clientKeyFromRequest(request)}`;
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

  const { mode, updatedAtMs } = await loadBrokerAccountMode();
  return NextResponse.json({
    mode,
    modeJa: brokerModeJa(mode),
    updatedAtMs,
    ordersEnabled: false,
    autoTradeHardOff: AUTO_TRADE_HARD_OFF,
  });
}

/**
 * PUT /api/broker/mode — set durable demo|live. Does not enable auto-trade.
 * Body: { mode: "demo" | "live", probe?: boolean }
 */
export async function PUT(request: Request) {
  const auth = await requireDeskAccess(request);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  const key = `broker-mode-put:${clientKeyFromRequest(request)}`;
  const rl = takeRateLimit(key, PUT_LIMIT, PUT_WINDOW_MS);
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const modeRaw =
    body && typeof body === "object" && "mode" in body
      ? (body as { mode?: unknown }).mode
      : undefined;
  if (!isBrokerAccountMode(modeRaw)) {
    return NextResponse.json(
      {
        error: "invalid_mode",
        messageJa: "mode は demo または live を指定してください。",
      },
      { status: 400 },
    );
  }

  const saved = await saveBrokerAccountMode(modeRaw);
  const wantProbe =
    body &&
    typeof body === "object" &&
    "probe" in body &&
    (body as { probe?: unknown }).probe === true;

  const status = wantProbe
    ? await probeLiveBrokerStatus()
    : undefined;

  return NextResponse.json({
    ok: true,
    mode: saved.mode,
    modeJa: brokerModeJa(saved.mode),
    updatedAtMs: saved.updatedAtMs,
    ordersEnabled: false,
    autoTradeHardOff: AUTO_TRADE_HARD_OFF,
    noteJa:
      "口座モードを保存しました。自動売買はオフのままです（実注文は出しません）。",
    ...(status ? { status } : {}),
  });
}
