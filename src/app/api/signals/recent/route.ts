import { loadServerPaper } from "@/lib/paper";
import { settleIfStale } from "@/lib/push/signal-watcher";
import {
  getFixedPnlWipeEpoch,
  listFixedPnlSnapshots,
  listServerNotices,
  loadFloatingPnlState,
  loadWatchStatus,
} from "@/lib/push";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  // Catch up on missed settlement when opening the desk wakes the server.
  const last = await loadFloatingPnlState();
  const checkedAt = last ? (last.barsCheckedAt ?? last.updatedAt) : 0;
  if (Date.now() - checkedAt > 60_000) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      settleIfStale(30_000),
      new Promise((r) => (timer = setTimeout(r, 8_000))),
    ]);
    clearTimeout(timer);
  }
  const [notices, fixedPnl, paper, floatingPnl, watch, fixedPnlWipeEpoch] =
    await Promise.all([
      listServerNotices(),
      listFixedPnlSnapshots(),
      loadServerPaper(),
      loadFloatingPnlState(),
      loadWatchStatus(),
      getFixedPnlWipeEpoch(),
    ]);
  return NextResponse.json(
    {
      notices,
      fixedPnl,
      /** Bumped on admin wipe — clients clear localStorage catch-up when newer. */
      fixedPnlWipeEpoch,
      paper,
      floatingPnl,
      /** Last server mid used for always-on open MTM (tab-closed). */
      serverMark: floatingPnl?.mark ?? null,
      serverMarkAt: floatingPnl?.updatedAt ?? null,
      /** Last successful watcher/keepalive tick (ms). Null = never / wiped. */
      watcherAt: watch?.lastTickAt ?? null,
      asOf: Date.now(),
    },
    {
      headers: {
        // Desk sync must never reuse a pre-keepalive empty body from CDN/browser.
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
      },
    },
  );
}
