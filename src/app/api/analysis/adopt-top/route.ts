import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import { topDisplayedWinners } from "@/lib/analysis/promote";
import {
  ensureAnalysisStoreHydrated,
  getAnalysisStore,
  getLoopSnapshot,
  setActiveRuleSet,
} from "@/lib/analysis/server-store";
import { promoteCandidates } from "@/lib/analysis/storage";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const LIMIT = 30;
const WINDOW_MS = 60_000;

/**
 * POST /api/analysis/adopt-top — durable「表示中12件をすべて採用」.
 * Promotes visible top-12 passers (best params per ruleId) into activeRuleSet
 * and persists so closed-app / always-on keep the stickies.
 */
export async function POST(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  try {
    const rl = takeRateLimit(
      `analysis-adopt-top:${clientKeyFromRequest(req)}`,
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

    await ensureAnalysisStoreHydrated();
    const store = getAnalysisStore();
    const ranked = store.lastResult?.ranked;
    if (!ranked?.length) {
      return NextResponse.json({ error: "no_analysis" }, { status: 404 });
    }

    const body = (await req.json().catch(() => ({}))) as { limit?: number };
    const limit =
      typeof body.limit === "number" && body.limit > 0
        ? Math.min(30, Math.floor(body.limit))
        : 12;

    const winners = topDisplayedWinners(ranked, store.activeRuleSet, limit);
    if (winners.length === 0) {
      return NextResponse.json({ error: "no_winners" }, { status: 400 });
    }

    const next = promoteCandidates(store.activeRuleSet, winners, ranked);
    await setActiveRuleSet(next);
    const snapshot = getLoopSnapshot();
    const uniqueRuleIds = [...new Set(winners.map((w) => w.ruleId))];

    return NextResponse.json({
      ok: true,
      winnerCount: winners.length,
      uniqueRuleIds,
      winnerIds: winners.map((w) => w.id),
      activeRuleSet: snapshot.activeRuleSet,
      promotedCount: snapshot.promotedCount,
      asOf: store.lastResult?.asOf ?? null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "adopt_top_failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
