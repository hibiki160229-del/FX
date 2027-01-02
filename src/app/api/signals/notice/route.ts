import { hasDistinctLevels } from "@/lib/alerts/entry";
import type { EntryAlert } from "@/lib/alerts";
import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  hasServerNotice,
  prependServerNotice,
  sendPushToAll,
  upsertServerNotices,
} from "@/lib/push";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { resolveLiveQuote } from "@/lib/providers";
import { DESK_OHLCV_INTERVAL } from "@/lib/realtime/config";
import { isBarFresh, marketState, signalInterval } from "@/lib/realtime/market-hours";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = 30;
const WINDOW_MS = 60_000;
const SYNC_LIMIT = 12;
const SYNC_WINDOW_MS = 60_000;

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

type SyncNotice = {
  id: string;
  side: "long" | "short";
  labelJa: "買い" | "売り";
  title: string;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
  rewardR: number;
  strength: number;
  reasons: string[];
  at: number;
  receivedAt?: number;
};

function parseSyncNotice(raw: unknown): SyncNotice | null {
  const alert = parseAlert({
    ...(raw && typeof raw === "object" ? raw : {}),
    risk:
      raw && typeof raw === "object" && "risk" in raw
        ? (raw as { risk: unknown }).risk
        : 1,
    signalIds:
      raw && typeof raw === "object" && "signalIds" in raw
        ? (raw as { signalIds: unknown }).signalIds
        : [],
    method:
      raw && typeof raw === "object" && "method" in raw
        ? (raw as { method: unknown }).method
        : "pct",
    atr:
      raw && typeof raw === "object" && "atr" in raw
        ? (raw as { atr: unknown }).atr
        : null,
  });
  if (!alert) return null;
  const receivedAt =
    raw && typeof raw === "object" && "receivedAt" in raw
      ? Number((raw as { receivedAt: unknown }).receivedAt)
      : undefined;
  return {
    id: alert.id,
    side: alert.side,
    labelJa: alert.labelJa,
    title: alert.title,
    entryPrice: alert.entryPrice,
    takeProfit: alert.takeProfit,
    stopLoss: alert.stopLoss,
    rewardR: alert.rewardR,
    strength: alert.strength,
    reasons: alert.reasons,
    at: alert.at,
    receivedAt: Number.isFinite(receivedAt) ? receivedAt : undefined,
  };
}

/**
 * PC desk announces → persist server お知らせ + Web Push so phone NoticeFeed
 * / push receive the same event (localStorage alone is per-device).
 *
 * Auth: desk session created with DESK_PASSWORD.
 * Unauthenticated strangers cannot persist notices or fan out Web Push.
 * Rate limits still apply.
 *
 * Also accepts `{ alerts, syncOnly: true }` to upload an existing PC feed
 * without firing push (catch-up after deploy / first phone open).
 */
export async function POST(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  try {
    const body = (await req.json()) as {
      alert?: unknown;
      alerts?: unknown;
      syncOnly?: boolean;
    };

    if (body.syncOnly === true && Array.isArray(body.alerts)) {
      const rl = takeRateLimit(
        `notice-sync:${clientKeyFromRequest(req)}`,
        SYNC_LIMIT,
        SYNC_WINDOW_MS,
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
      const parsed = body.alerts
        .slice(0, 40)
        .map(parseSyncNotice)
        .filter((n): n is SyncNotice => n != null && hasDistinctLevels(n));
      if (parsed.length === 0) {
        return NextResponse.json({ error: "invalid_alerts" }, { status: 400 });
      }
      const result = await upsertServerNotices(parsed);
      return NextResponse.json({ ok: true, syncOnly: true, ...result });
    }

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

    const alert = parseAlert(body.alert);
    if (!alert || !hasDistinctLevels(alert)) {
      return NextResponse.json({ error: "invalid_alert" }, { status: 400 });
    }

    const already = await hasServerNotice(alert.id);
    if (!already) {
      const state = marketState(await resolveLiveQuote());
      const fresh = isBarFresh(alert.at, signalInterval([...alert.signalIds, alert.id], DESK_OHLCV_INTERVAL));
      if (state !== "open" || !fresh) {
        return NextResponse.json({
          ok: true,
          added: false,
          skipped: state === "open" ? "stale" : state,
          paperOpened: false,
          pushed: 0,
        });
      }
      await prependServerNotice(alert);
      const push = await sendPushToAll({
        title: `マネーゲーム — ${alert.labelJa}エントリー`,
        body: `入 ${alert.entryPrice.toFixed(3)} / 利確 ${alert.takeProfit.toFixed(3)} / 損切 ${alert.stopLoss.toFixed(3)}（${alert.rewardR}R）`,
        url: "/#notices",
        tag: alert.id,
      });
      return NextResponse.json({
        ok: true,
        added: true,
        paperOpened: false,
        pushed: push.sent,
        pushFailed: push.failed,
      });
    }

    return NextResponse.json({
      ok: true,
      added: false,
      paperOpened: false,
      pushed: 0,
    });
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
}
