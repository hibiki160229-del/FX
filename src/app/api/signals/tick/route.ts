import {
  startSignalWatcher,
  tickFloatingPnl,
  tickSignalWatch,
} from "@/lib/push";
import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import { TICK_RATE_LIMIT } from "@/lib/analysis/loop-config";
import { requirePrivilegedAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Keepalive / manual tick for server-side signal watch + push.
 * Body (optional): { mtmOnly?: boolean } — dense closed-app path: desk 1m
 * entry fire (EntryAlerts parity) + floating/fixed PnL / TP-SL. Full multi-TF
 * scan runs when mtmOnly is omitted.
 */
export async function POST(req: Request) {
  const auth = await requirePrivilegedAccess(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: "admin authorization required", reason: auth.reason },
      { status: 403 },
    );
  }

  const key = `signal-tick:${clientKeyFromRequest(req)}`;
  const rl = takeRateLimit(key, TICK_RATE_LIMIT.limit, TICK_RATE_LIMIT.windowMs);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: "too_many_requests",
        retryAfterMs: rl.retryAfterMs,
      },
      { status: 429 },
    );
  }

  // Mirror analysis/tick: ensure in-process watchers restart after idle wake.
  startSignalWatcher();

  let body: { mtmOnly?: boolean } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // empty ok
  }

  try {
    const result =
      body.mtmOnly === true ? await tickFloatingPnl() : await tickSignalWatch();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "tick failed" },
      { status: 500 },
    );
  }
}
