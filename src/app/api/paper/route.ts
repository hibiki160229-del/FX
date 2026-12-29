import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  loadServerPaper,
  putServerPaper,
  sanitizePaperState,
} from "@/lib/paper";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = 60;
const WINDOW_MS = 60_000;

/** Durable virtual account (shared across PC/phone; survives closed tabs). */
export async function GET(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  const paper = await loadServerPaper();
  return NextResponse.json({ paper, asOf: Date.now() });
}

/**
 * Client catch-up / manual desk commits.
 * Rejects stale payloads so an idle localStorage shell cannot wipe server fills.
 */
export async function PUT(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  try {
    const rl = takeRateLimit(
      `paper-put:${clientKeyFromRequest(req)}`,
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

    const body = (await req.json()) as { paper?: unknown };
    const clean = sanitizePaperState(body.paper);
    if (!clean) {
      return NextResponse.json({ error: "invalid_paper" }, { status: 400 });
    }
    const result = await putServerPaper(clean);
    return NextResponse.json({
      ok: true,
      accepted: result.accepted,
      paper: result.paper,
      asOf: Date.now(),
    });
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
}
