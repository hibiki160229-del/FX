import { loadServerPaper } from "@/lib/paper";
import {
  listFixedPnlSnapshots,
  listServerNotices,
  loadFloatingPnlState,
  loadWatchStatus,
} from "@/lib/push";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [notices, fixedPnl, paper, floatingPnl, watch] = await Promise.all([
    listServerNotices(),
    listFixedPnlSnapshots(),
    loadServerPaper(),
    loadFloatingPnlState(),
    loadWatchStatus(),
  ]);
  return NextResponse.json({
    notices,
    fixedPnl,
    paper,
    floatingPnl,
    /** Last server mid used for always-on open MTM (tab-closed). */
    serverMark: floatingPnl?.mark ?? null,
    serverMarkAt: floatingPnl?.updatedAt ?? null,
    /** Last successful watcher/keepalive tick (ms). Null = never / wiped. */
    watcherAt: watch?.lastTickAt ?? null,
    asOf: Date.now(),
  });
}
