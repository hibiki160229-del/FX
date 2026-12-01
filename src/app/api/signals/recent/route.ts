import { listFixedPnlSnapshots, listServerNotices } from "@/lib/push";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    notices: listServerNotices(),
    fixedPnl: listFixedPnlSnapshots(),
    asOf: Date.now(),
  });
}
