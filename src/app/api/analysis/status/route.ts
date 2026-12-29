import { ANALYSIS_INTERVAL_MS } from "@/lib/analysis/loop-config";
import {
  isAnalysisSchedulerStarted,
  startAnalysisScheduler,
} from "@/lib/analysis/scheduler";
import {
  ensureAnalysisStoreHydrated,
  getLastAnalysisResult,
  getLoopSnapshot,
} from "@/lib/analysis/server-store";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/analysis/status — last-run snapshot for the always-on loop.
 */
export async function GET(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  // Ensure the loop is armed even if instrumentation was skipped (some hosts).
  startAnalysisScheduler();
  await ensureAnalysisStoreHydrated();
  const snapshot = getLoopSnapshot();
  const last = getLastAnalysisResult();
  return NextResponse.json({
    ok: true,
    loop: {
      intervalMs: ANALYSIS_INTERVAL_MS,
      schedulerStarted: isAnalysisSchedulerStarted(),
      ...snapshot,
    },
    result: last,
  });
}