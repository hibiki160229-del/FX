import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  getFixedPnlWipeEpoch,
  listFixedPnlSnapshots,
} from "@/lib/push/fixed-pnl-store";
import { settleIfStale } from "@/lib/push/signal-watcher";
import {
  deskUnauthorizedBody,
  requireDeskAccess,
} from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = 40;
const WINDOW_MS = 60_000;
/** Phone/PC share frozen 固定仮損益 rows (yen) — localStorage alone is per-device. */
export async function GET(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  const [items, wipeEpoch] = await Promise.all([
    listFixedPnlSnapshots(),
    getFixedPnlWipeEpoch(),
  ]);
  return NextResponse.json(
    {
      items,
      wipeEpoch,
      asOf: Date.now(),
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
      },
    },
  );
}

export async function POST(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  try {
    const rl = takeRateLimit(
      `fixed-pnl:${clientKeyFromRequest(req)}`,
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

    // Settlement is decided only by the server's bar replay. Rows sent by
    // older open tabs are ignored; the call just prompts that replay.
    await settleIfStale(5_000);
    const [items, wipeEpoch] = await Promise.all([
      listFixedPnlSnapshots(),
      getFixedPnlWipeEpoch(),
    ]);
    return NextResponse.json({ ok: true, wipeEpoch, count: items.length, upserted: 0 });
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
}
