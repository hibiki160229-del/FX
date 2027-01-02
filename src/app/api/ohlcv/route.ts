import { denyWithoutDeskAccess } from "@/lib/server/auth";
import { OHLCV_RATE_LIMIT } from "@/lib/analysis/loop-config";
import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import { fetchUsdJpyOhlcv } from "@/lib/data/fetch-ohlcv";
import {
  sanitizeOhlcvInterval,
  sanitizeOhlcvRange,
} from "@/lib/data/ohlcv-allowlist";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await denyWithoutDeskAccess(request);
  if (denied) return denied;
  const key = `ohlcv:${clientKeyFromRequest(request)}`;
  const rl = takeRateLimit(key, OHLCV_RATE_LIMIT.limit, OHLCV_RATE_LIMIT.windowMs);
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

  const { searchParams } = new URL(request.url);
  const range = sanitizeOhlcvRange(searchParams.get("range"), "1mo");
  const interval = sanitizeOhlcvInterval(searchParams.get("interval"), "1h");

  const payload = await fetchUsdJpyOhlcv(range, interval);
  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "private, max-age=15",
    },
  });
}