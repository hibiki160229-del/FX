import { PRICING_RATE_LIMIT } from "@/lib/analysis/loop-config";
import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  liveBrokerStatusLocal,
  probeLiveBrokerStatus,
} from "@/lib/broker";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Broker readiness for active demo|live mode — credentials + read-only probe.
 * Never places orders. Auto-trade stays locked off.
 */
export async function GET(request: Request) {
  const auth = await requireDeskAccess(request);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  const key = `broker-status:${clientKeyFromRequest(request)}`;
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
  const probe = url.searchParams.get("probe") !== "0";

  const status = probe
    ? await probeLiveBrokerStatus()
    : await liveBrokerStatusLocal();

  return NextResponse.json({
    ...status,
    /** Explicit: this route never accepts or fires orders. */
    ordersEnabled: false,
  });
}
