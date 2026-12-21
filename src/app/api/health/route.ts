import { startKeepWarm } from "@/lib/push/keep-warm";
import { startSignalWatcher } from "@/lib/push/signal-watcher";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cheap liveness probe for the in-process keep-warm loop.
 * Also re-arms the signal watcher if a host pause dropped its timers.
 * No secrets and no market fetch.
 */
export async function GET() {
  startSignalWatcher();
  startKeepWarm();
  return NextResponse.json(
    { ok: true },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
