import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  ensureAnalysisStoreHydrated,
  getLoopSnapshot,
  setActiveRuleSet,
} from "@/lib/analysis/server-store";
import { isRuleSet } from "@/lib/analysis/storage";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const LIMIT = 60;
const WINDOW_MS = 60_000;

/**
 * PUT /api/analysis/rules — sync desk rule set (user adopt / pack apply).
 * Rate-limited like paper PUT; persists to durable storage so always-on
 * merge and closed-app fire keep stickies across restarts — not only
 * localStorage on the open desk.
 */
export async function PUT(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  try {
    const rl = takeRateLimit(
      `analysis-rules:${clientKeyFromRequest(req)}`,
      LIMIT,
      WINDOW_MS,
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

    const body = (await req.json()) as { ruleSet?: unknown };
    if (!isRuleSet(body.ruleSet)) {
      return NextResponse.json({ error: "invalid_rule_set" }, { status: 400 });
    }

    await setActiveRuleSet(body.ruleSet);
    const snapshot = getLoopSnapshot();
    return NextResponse.json({
      ok: true,
      activeRuleSet: snapshot.activeRuleSet,
      promotedCount: snapshot.activeRuleSet.rules.filter((r) => r.enabled)
        .length,
      asOf: Date.now(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "rules_put_failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  await ensureAnalysisStoreHydrated();
  const snapshot = getLoopSnapshot();
  return NextResponse.json({
    ok: true,
    activeRuleSet: snapshot.activeRuleSet,
    promotedCount: snapshot.promotedCount,
    asOf: snapshot.asOf,
  });
}
