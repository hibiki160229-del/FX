import { loadServerPaper } from "@/lib/paper";
import { listFixedPnlSnapshots, listServerNotices } from "@/lib/push";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [notices, fixedPnl, paper] = await Promise.all([
    listServerNotices(),
    listFixedPnlSnapshots(),
    loadServerPaper(),
  ]);
  return NextResponse.json({
    notices,
    fixedPnl,
    paper,
    asOf: Date.now(),
  });
}
