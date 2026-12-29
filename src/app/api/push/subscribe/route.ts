import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  upsertPushSubscription,
  type StoredPushSubscription,
} from "@/lib/push";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Soft cap: subscribe is cheap but must not become an SSRF fan-out seed. */
const SUBSCRIBE_LIMIT = 20;
const SUBSCRIBE_WINDOW_MS = 60_000;

export async function POST(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  try {
    const rl = takeRateLimit(
      `push-sub:${clientKeyFromRequest(req)}`,
      SUBSCRIBE_LIMIT,
      SUBSCRIBE_WINDOW_MS,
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

    const body = (await req.json()) as {
      subscription?: StoredPushSubscription;
    };
    const sub = body.subscription;
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
      return NextResponse.json(
        { error: "invalid subscription" },
        { status: 400 },
      );
    }

    const result = await upsertPushSubscription(sub);
    if (!result.ok) {
      return NextResponse.json(
        { error: "endpoint_not_allowed", reason: result.reason },
        { status: 400 },
      );
    }
    return NextResponse.json({ ok: true, count: result.count });
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
}
