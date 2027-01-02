import {
  deskSessionCookieValid,
  isSameOriginWrite,
  readCookieHeader,
} from "./desk-session";

export type DeskAuthResult = {
  ok: boolean;
  reason?: string;
  via?: "desk_password";
};

/**
 * Shared desk state. Only a session created with DESK_PASSWORD opens it.
 * Platform identities (including API keys admitted on a public app) and
 * bearer tokens grant no desk access.
 */
export async function requireDeskAccess(req: Request): Promise<DeskAuthResult> {
  let valid = false;
  try {
    valid = await deskSessionCookieValid(readCookieHeader(req));
  } catch {
    return { ok: false, reason: "session_unavailable" };
  }
  if (!valid) return { ok: false, reason: "unauthorized" };
  if (!isSameOriginWrite(req)) return { ok: false, reason: "cross_site" };
  return { ok: true, reason: "desk_password", via: "desk_password" };
}

export function deskUnauthorizedBody(auth: DeskAuthResult): {
  error: string;
  reason?: string;
} {
  return {
    error: "owner authorization required",
    ...(auth.reason ? { reason: auth.reason } : {}),
  };
}

/** Returns a 401 response for callers without desk access, else null. */
export async function denyWithoutDeskAccess(req: Request): Promise<Response | null> {
  const auth = await requireDeskAccess(req);
  if (auth.ok) return null;
  return Response.json(deskUnauthorizedBody(auth), {
    status: 401,
    headers: { "Cache-Control": "no-store" },
  });
}
