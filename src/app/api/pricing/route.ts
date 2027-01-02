import { denyWithoutDeskAccess } from "@/lib/server/auth";
import { PRICING_RATE_LIMIT } from "@/lib/analysis/loop-config";
import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  getCachedLiveQuote,
  providerStatusFromQuote,
  resolveLiveQuote,
} from "@/lib/providers";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Serve cached quote without an upstream fetch when younger than this. */
const PRICING_CACHE_FRESH_MS = 5_000;

/** Snapshot live USD/JPY quote (Yahoo primary → optional OANDA). */
export async function GET(request: Request) {
  const denied = await denyWithoutDeskAccess(request);
  if (denied) return denied;
  const key = `pricing:${clientKeyFromRequest(request)}`;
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

  const cached = getCachedLiveQuote();
  const cacheFresh =
    !!cached && Date.now() - cached.time <= PRICING_CACHE_FRESH_MS;

  let quote = cached;
  if (!cacheFresh) {
    try {
      quote = await resolveLiveQuote();
    } catch {
      quote = getCachedLiveQuote();
    }
  }

  return NextResponse.json({
    /** Always true — free Yahoo path needs no secrets. */
    configured: true,
    quote,
    status: providerStatusFromQuote(quote),
  });
}
