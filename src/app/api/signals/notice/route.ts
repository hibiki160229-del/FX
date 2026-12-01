import type { EntryAlert } from "@/lib/alerts";
import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  hasServerNotice,
  prependServerNotice,
  sendPushToAll,
} from "@/lib/push";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = 30;
const WINDOW_MS = 60_000;

function parseAlert(raw: unknown): EntryAlert | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  if (typeof a.id !== "string" || !a.id || a.id.length > 200) return null;
  if (a.side !== "long" && a.side !== "short") return null;
  if (a.labelJa !== "買い" && a.labelJa !== "売り") return null;
  if (typeof a.title !== "string" || !a.title || a.title.length > 240) return null;
  const entryPrice = Number(a.entryPrice);
  const takeProfit = Number(a.takeProfit);
  const stopLoss = Number(a.stopLoss);
  const rewardR = Number(a.rewardR);
  const strength = Number(a.strength);
  const risk = Number(a.risk);
  const at = Number(a.at);
  if (
    ![entryPrice, takeProfit, stopLoss, rewardR, strength, risk, at].every(
      (n) => Number.isFinite(n),
    )
  ) {
    return null;
  }
  if (entryPrice <= 0) return null;
  const reasons = Array.isArray(a.reasons)
    ? a.reasons
        .filter((r): r is string => typeof r === "string")
        .map((r) => r.slice(0, 240))
        .slice(0, 12)
    : [];
  const signalIds = Array.isArray(a.signalIds)
    ? a.signalIds
        .filter((r): r is string => typeof r === "string")
        .map((r) => r.slice(0, 80))
        .slice(0, 20)
    : [];
  const method = a.method === "pct" ? "pct" : "atr";
  const atr =
    a.atr == null ? null : Number.isFinite(Number(a.atr)) ? Number(a.atr) : null;

  return {
    id: a.id,
    side: a.side,
    labelJa: a.labelJa,
    title: a.title.slice(0, 240),
    reasons,
    signalIds,
    strength,
    entryPrice,
    takeProfit,
    stopLoss,
    risk,
    rewardR,
    atr,
    method,
    at,
  };
}

/**
 * PC desk announces → persist server お知らせ + Web Push so phone NoticeFeed
 * / push receive the same event (localStorage alone is per-device).
 */
export async function POST(req: Request) {
  try {
    const rl = takeRateLimit(
      `notice-pub:${clientKeyFromRequest(req)}`,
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

    const body = (await req.json()) as { alert?: unknown };
    const alert = parseAlert(body.alert);
    if (!alert) {
      return NextResponse.json({ error: "invalid_alert" }, { status: 400 });
    }

    const already = hasServerNotice(alert.id);
    if (!already) {
      prependServerNotice(alert);
      const push = await sendPushToAll({
        title: `円脈 — ${alert.labelJa}エントリー`,
        body: `入 ${alert.entryPrice.toFixed(3)} / 利確 ${alert.takeProfit.toFixed(3)} / 損切 ${alert.stopLoss.toFixed(3)}（${alert.rewardR}R）`,
        url: "/#notices",
        tag: alert.id,
      });
      return NextResponse.json({
        ok: true,
        added: true,
        pushed: push.sent,
        pushFailed: push.failed,
      });
    }

    return NextResponse.json({ ok: true, added: false, pushed: 0 });
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
}
