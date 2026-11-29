import { tickSignalWatch } from "@/lib/push";
import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import { TICK_RATE_LIMIT } from "@/lib/analysis/loop-config";
import { requireAdminToken } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Keepalive / manual tick for server-side signal watch + push. */
export async function POST(req: Request) {
  const auth = requireAdminToken(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: "admin authorization required", reason: auth.reason },
      { status: 403 },
    );
  }

  const key = `signal-tick:${clientKeyFromRequest(req)}`;
  const rl = takeRateLimit(key, TICK_RATE_LIMIT.limit, TICK_RATE_LIMIT.windowMs);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: "too_many_requests",
        retryAfterMs: rl.retryAfterMs,
      },
      { status: 429 },
    );
  }

  try {
    const result = await tickSignalWatch();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "tick failed" },
      { status: 500 },
    );
  }
}
