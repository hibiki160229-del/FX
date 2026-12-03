import { loadServerPaper } from "@/lib/paper";
import {
  listFixedPnlSnapshots,
  listServerNotices,
  loadFloatingPnlState,
} from "@/lib/push";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [notices, fixedPnl, paper, floatingPnl] = await Promise.all([
    listServerNotices(),
    listFixedPnlSnapshots(),
    loadServerPaper(),
    loadFloatingPnlState(),
  ]);
  return NextResponse.json({
    notices,
    fixedPnl,
    paper,
    floatingPnl,
    /** Last server mid used for always-on open MTM (tab-closed). */
    serverMark: floatingPnl?.mark ?? null,
    serverMarkAt: floatingPnl?.updatedAt ?? null,
    asOf: Date.now(),
  });
}
