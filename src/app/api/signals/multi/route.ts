import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  buildEntryAlerts,
  buildRuleBtLookup,
  resolveOppositeEntryAlerts,
  type EntryAlert,
} from "@/lib/alerts";
import { ensureAnalysisStoreHydrated } from "@/lib/analysis/server-store";
import { resolveLiveQuote } from "@/lib/providers";
import {
  barsForLiveEval,
  intervalBarSeconds,
} from "@/lib/realtime/apply-live-mark";
import { canFireSignals } from "@/lib/realtime/market-hours";
import { collectMultiTfHints } from "@/lib/signals";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import type { SignalHint } from "@/lib/types";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Read-only multi-TF desk/HOLD signals for the live desk UI. */
export async function GET(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  const key = `signals-multi:${clientKeyFromRequest(req)}`;
  // Client polls ~1/min; allow brief multi-tab overlap without 429.
  const rl = takeRateLimit(key, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "too_many_requests", retryAfterMs: rl.retryAfterMs },
      { status: 429 },
    );
  }

  try {
    const [{ series, hints }, quote] = await Promise.all([
      collectMultiTfHints(),
      resolveLiveQuote(),
    ]);
    const alerts: EntryAlert[] = [];
    const byInterval = new Map<string, SignalHint[]>();
    for (const h of hints) {
      const k = h.interval ?? "unknown";
      const list = byInterval.get(k) ?? [];
      list.push(h);
      byInterval.set(k, list);
    }
    const store = await ensureAnalysisStoreHydrated();
    const ruleBtLookup =
      store.lastResult?.ranked && store.lastResult.ranked.length > 0
        ? buildRuleBtLookup(store.lastResult.ranked, store.activeRuleSet)
        : undefined;
    for (const [interval, tfHints] of byInterval) {
      const pack = series.find((s) => s.interval === interval);
      if (!pack || pack.source === "sample" || !canFireSignals(quote, pack.bars, interval)) continue;
      const bars = barsForLiveEval(
        pack.bars,
        quote,
        intervalBarSeconds(interval),
        interval,
      );
      if (bars.length < 30) continue;
      const mark =
        quote && Number.isFinite(quote.mid) && quote.mid > 0
          ? quote.mid
          : (bars[bars.length - 1]?.close ?? 0);
      alerts.push(
        ...buildEntryAlerts(tfHints, bars, mark, { ruleBtLookup }),
      );
    }

    return NextResponse.json({
      ok: true,
      asOf: Date.now(),
      intervals: series.map((s) => ({
        interval: s.interval,
        bars: s.bars.length,
        source: s.source,
      })),
      hints,
      // Multi-TF merge can otherwise surface buy+sell together.
      alerts: resolveOppositeEntryAlerts(alerts, { ruleBtLookup }),
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "multi-tf failed" },
      { status: 500 },
    );
  }
}
