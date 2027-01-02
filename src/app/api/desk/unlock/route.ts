import { visitorAddress } from "@/lib/server/visitor";
import type { UnlockProof } from "@/lib/unlock-proof";
import {
  attemptUnlock,
  DESK_DEVICE_COOKIE,
  DESK_SESSION_COOKIE,
  deskSessionCookieOptions,
  DEVICE_COOKIE_MAX_AGE,
  isDeskPasswordConfigured,
  isSameOriginWrite,
  mintDeskSessionCookieValue,
  mintDeviceCookieValue,
  readCookieHeader,
  revokeDeskSession,
} from "@/lib/server/desk-session";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/desk/unlock — check DESK_PASSWORD on the server and start a session. */
export async function POST(req: Request) {
  if (!isSameOriginWrite(req)) {
    return NextResponse.json({ ok: false, error: "cross_site" }, { status: 403 });
  }
  if (!isDeskPasswordConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "password_not_configured",
        messageJa: "デスクパスワードが未設定です。App Secrets に DESK_PASSWORD を追加してください。",
      },
      { status: 503 },
    );
  }

  let password = "";
  let proof: UnlockProof | undefined;
  try {
    const text = await req.text();
    if (text.length > 2000) throw new Error("too large");
    const body = JSON.parse(text) as { password?: unknown; proof?: Partial<UnlockProof> };
    password = typeof body?.password === "string" ? body.password : "";
    const p = body?.proof;
    if (typeof p?.challenge === "string" && typeof p.nonce === "string") {
      proof = { challenge: p.challenge, nonce: p.nonce };
    }
  } catch {
    return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  }

  try {
    const cookies = readCookieHeader(req);
    const result = await attemptUnlock(password, cookies, visitorAddress(req), proof);
    if (!result.ok && result.challenge) {
      return NextResponse.json({ ok: false, error: "proof_required", ...result.challenge }, { status: 428 });
    }
    if (!result.ok && result.lockedForMs) {
      const minutes = Math.ceil(result.lockedForMs / 60_000);
      return NextResponse.json(
        {
          ok: false,
          error: "rate_limited",
          messageJa: `試行回数が多すぎます。約${minutes}分後にもう一度お試しください。`,
        },
        { status: 429, headers: { "Retry-After": String(Math.ceil(result.lockedForMs / 1000)) } },
      );
    }
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: "invalid_password", messageJa: "パスワードが違います。" },
        { status: 401 },
      );
    }
    await revokeDeskSession(cookies);
    const res = NextResponse.json({ ok: true, unlocked: true });
    res.cookies.set(DESK_SESSION_COOKIE, await mintDeskSessionCookieValue(), deskSessionCookieOptions(req));
    res.cookies.set(
      DESK_DEVICE_COOKIE,
      await mintDeviceCookieValue(),
      deskSessionCookieOptions(req, DEVICE_COOKIE_MAX_AGE),
    );
    return res;
  } catch {
    return NextResponse.json(
      { ok: false, error: "unavailable", messageJa: "解除できませんでした。しばらくしてから再試行してください。" },
      { status: 503 },
    );
  }
}
