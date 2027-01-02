import {
  DESK_SESSION_COOKIE,
  deskSessionCookieOptions,
  deskSessionCookieValid,
  isSameOriginWrite,
  readCookieHeader,
  revokeAllDeskSessions,
  revokeDeskSession,
} from "@/lib/server/desk-session";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/desk/logout — end this session, or every session with { all: true }. */
export async function POST(req: Request) {
  if (!isSameOriginWrite(req)) {
    return NextResponse.json({ ok: false, error: "cross_site" }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as { all?: unknown } | null;
  const cookies = readCookieHeader(req);
  if (body?.all === true && (await deskSessionCookieValid(cookies))) {
    await revokeAllDeskSessions();
  } else {
    await revokeDeskSession(cookies);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(DESK_SESSION_COOKIE, "", deskSessionCookieOptions(req, 0));
  return res;
}
