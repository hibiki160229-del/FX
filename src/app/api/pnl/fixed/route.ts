import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  listFixedPnlSnapshots,
  upsertFixedPnlSnapshots,
  type FixedPnlSnapshot,
} from "@/lib/push/fixed-pnl-store";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = 40;
const WINDOW_MS = 60_000;

function parseRows(raw: unknown): FixedPnlSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: FixedPnlSnapshot[] = [];
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    if (typeof r.key !== "string" || r.key.length > 200) continue;
    if (typeof r.title !== "string" || r.title.length > 240) continue;
    if (r.zone !== "tp" && r.zone !== "sl") continue;
    if (r.kind !== "signal" && r.kind !== "position") continue;
    const pnl = Number(r.pnl);
    const when = Number(r.when);
    const valuedAt = Number(r.valuedAt);
    if (![pnl, when, valuedAt].every((n) => Number.isFinite(n))) continue;
    const side =
      r.side === "long" ||
      r.side === "short" ||
      r.side === "buy" ||
      r.side === "sell"
        ? r.side
        : "long";
    out.push({
      key: r.key,
      title: r.title.slice(0, 240),
      when,
      zone: r.zone,
      pnl: pnl === 0 ? 0 : pnl,
      kind: r.kind,
      side,
      valuedAt,
      updatedAt: Date.now(),
    });
  }
  return out;
}

/** Phone/PC share frozen 固定仮損益 rows (yen) — localStorage alone is per-device. */
export async function GET() {
  return NextResponse.json({
    items: await listFixedPnlSnapshots(),
    asOf: Date.now(),
  });
}

export async function POST(req: Request) {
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
    return NextResponse.json({ ok: true, ...result });
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
}
