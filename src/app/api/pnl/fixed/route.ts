import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  clearFixedPnlSnapshots,
  getFixedPnlWipeEpoch,
  listFixedPnlSnapshots,
  upsertFixedPnlSnapshots,
  type FixedPnlSnapshot,
} from "@/lib/push/fixed-pnl-store";
import { isPlausiblePrice, normalizeFixedPnlYen } from "@/lib/pnl/fixed-overview";
import {
  deskUnauthorizedBody,
  requireAdminToken,
  requireDeskAccess,
} from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = 40;
const WINDOW_MS = 60_000;
/** Per-request batch guard; clients chunk larger catch-ups (no history cap). */
const FIXED_PNL_POST_BATCH_MAX = 200;

function parseRows(raw: unknown): FixedPnlSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: FixedPnlSnapshot[] = [];
  for (const item of raw.slice(0, FIXED_PNL_POST_BATCH_MAX)) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    if (typeof r.key !== "string" || r.key.length > 200) continue;
    if (typeof r.title !== "string" || r.title.length > 240) continue;
    if (r.zone !== "tp" && r.zone !== "sl") continue;
    if (r.kind !== "signal" && r.kind !== "position") continue;
    const pnl = normalizeFixedPnlYen(Number(r.pnl));
    const when = Number(r.when);
    const valuedAt = Number(r.valuedAt);
    if (![when, valuedAt].every((n) => Number.isFinite(n))) continue;
    const side =
      r.side === "long" ||
      r.side === "short" ||
      r.side === "buy" ||
      r.side === "sell"
        ? r.side
        : "long";
    const clientUpdated = Number(r.updatedAt);
    const entryPrice = Number(r.entryPrice);
    out.push({
      key: r.key,
      title: r.title.slice(0, 240),
      when,
      zone: r.zone,
      pnl,
      kind: r.kind,
      side,
      valuedAt,
      // Prefer client first-freeze time for settle-day calendar; else now.
      updatedAt:
        Number.isFinite(clientUpdated) && clientUpdated > 0
          ? clientUpdated
          : Date.now(),
      ...(isPlausiblePrice(entryPrice) ? { entryPrice } : {}),
    });
  }
  return out;
}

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

    const body = (await req.json()) as { items?: unknown };
    const items = parseRows(body.items);
    if (items.length === 0) {
      return NextResponse.json({ error: "invalid_items" }, { status: 400 });
    }
    const result = await upsertFixedPnlSnapshots(items);
    const wipeEpoch = await getFixedPnlWipeEpoch();
    return NextResponse.json({ ok: true, wipeEpoch, ...result });
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
}

/**
 * Admin wipe: delete all frozen rows + bump wipeEpoch so clients drop
 * localStorage catch-up (clears mixed ¥100k / ¥30k leftovers).
 */
export async function DELETE(req: Request) {
  const auth = requireAdminToken(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: "admin authorization required", reason: auth.reason },
      { status: auth.reason === "admin_token_not_configured" ? 403 : 401 },
    );
  }
  try {
    const result = await clearFixedPnlSnapshots();
    return NextResponse.json({ ok: true, ...result });
  } catch {
    return NextResponse.json({ ok: false, error: "wipe_failed" }, { status: 500 });
  }
}
