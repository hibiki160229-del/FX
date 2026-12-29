import {
  clientKeyFromRequest,
  takeRateLimit,
} from "@/lib/analysis/rate-limit";
import {
  DESK_SESSION_COOKIE,
  deskPasswordMatches,
  deskSessionCookieOptions,
  isDeskPasswordConfigured,
  mintDeskSessionCookieValue,
} from "@/lib/server/desk-session";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = 8;
const WINDOW_MS = 60_000;

/**
 * POST /api/desk/unlock — check DESK_PASSWORD on the server and set an
 * httpOnly session cookie. The expected password is never sent to the client.
 */
export async function POST(req: Request) {
  const rl = takeRateLimit(
    `desk-unlock:${clientKeyFromRequest(req)}`,
    LIMIT,
    WINDOW_MS,
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "rate_limited" },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000) || 1),
        },
      },
    );
  }

  if (!isDeskPasswordConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "password_not_configured",
        messageJa:
          "デスクパスワードが未設定です。App Secrets に DESK_PASSWORD を追加してください。",
      },
      { status: 503 },
    );
  }

  let password = "";
  try {
    const body = (await req.json()) as { password?: unknown };
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  }

  if (!deskPasswordMatches(password)) {
    return NextResponse.json(
      {
        ok: false,
        error: "invalid_password",
        messageJa: "パスワードが違います。",
      },
      { status: 401 },
    );
  }

  const value = await mintDeskSessionCookieValue();
  const res = NextResponse.json({ ok: true, unlocked: true });
  res.cookies.set(DESK_SESSION_COOKIE, value, deskSessionCookieOptions(req));
  return res;
}
