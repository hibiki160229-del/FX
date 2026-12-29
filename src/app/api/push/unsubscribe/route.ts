import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import { isAllowedPushEndpoint, removePushSubscription } from "@/lib/push";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNSUB_LIMIT = 40;
const UNSUB_WINDOW_MS = 60_000;

export async function POST(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  try {
    const rl = takeRateLimit(
      `push-unsub:${clientKeyFromRequest(req)}`,
      UNSUB_LIMIT,
      UNSUB_WINDOW_MS,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "rate_limited" },
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000) || 1),
          },
        },
      );
    }

    const body = (await req.json()) as { endpoint?: string };
    if (!body.endpoint) {
      return NextResponse.json({ error: "missing endpoint" }, { status: 400 });
    }
    // Refuse to act on non-allowlisted hosts (no SSRF surface; keep API honest)
    if (!isAllowedPushEndpoint(body.endpoint)) {
      return NextResponse.json(
        { error: "endpoint_not_allowed" },
        { status: 400 },
      );
    }
    const count = await removePushSubscription(body.endpoint);
    return NextResponse.json({ ok: true, count });
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
}
