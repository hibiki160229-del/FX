import { listFixedPnlSnapshots, listServerNotices } from "@/lib/push";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [notices, fixedPnl] = await Promise.all([
    listServerNotices(),
    listFixedPnlSnapshots(),
  ]);
  return NextResponse.json({
    notices,
    fixedPnl,
    asOf: Date.now(),
  });
}
