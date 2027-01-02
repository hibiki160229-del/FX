import { getIdentity } from "../../../cursor/identity";
import {
  deskSessionCookieValid,
  isSameOriginWrite,
  readCookieHeader,
  secretEqual,
} from "./desk-session";

export type AdminAuthResult = {
  ok: boolean;
  reason?: string;
};

export type DeskAuthResult = {
  ok: boolean;
  reason?: string;
  via?: "admin_token" | "identity" | "desk_password";
};

/**
 * Dedicated admin / keepalive secrets only.
 * Never accept CURSOR_API_KEY here — that key opens the private-app gate and
 * must not also authorize privileged app routes (blast-radius separation).
 * Cursor identity alone is not enough for expensive/admin routes.
 */
function configuredAdminSecrets(): string[] {
  const raw = [
    process.env.ENMYAKU_ADMIN_TOKEN,
    process.env.ENMYAKU_KEEPALIVE_TOKEN,
    process.env.ANALYSIS_ADMIN_TOKEN,
  ];
  return raw
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((v) => v.length > 0);
}

function adminTokenFromRequest(req: Request): string {
  const bearer = req.headers.get("authorization");
  if (bearer?.toLowerCase().startsWith("bearer ")) {
    return bearer.slice(7).trim();
  }
  const alt = req.headers.get("x-enmyaku-admin-token");
  if (alt) return alt.trim();
  return "";
}

/**
 * Strict admin-token check for privileged routes.
 * Fails closed when no dedicated secret is configured or the request does not
 * present a matching token. Does not read CURSOR_API_KEY and does not accept
 * Cursor identity alone.
 */
export function requireAdminToken(req: Request): AdminAuthResult {
  const secrets = configuredAdminSecrets();
  if (secrets.length === 0) {
    return { ok: false, reason: "admin_token_not_configured" };
  }

  // Prefer dedicated app header.
  const dedicated = adminTokenFromRequest(req);
  if (dedicated) {
    if (secrets.some((s) => secretEqual(s, dedicated))) {
      return { ok: true, reason: "admin_token" };
    }
    return { ok: false, reason: "invalid_admin_token" };
  }

  // Legacy: x-cursor-app-token may carry the dedicated keepalive secret value
  // (not the Cursor platform API key). Only accept an exact secret match.
  const gateHeader = req.headers.get("x-cursor-app-token")?.trim() ?? "";
  if (gateHeader && secrets.some((s) => secretEqual(s, gateHeader))) {
    return { ok: true, reason: "admin_token" };
  }

  return { ok: false, reason: "missing_admin_token" };
}

/**
 * Alias for privileged tick/analyze/notice routes — always requires a dedicated
 * ENMYAKU_* / ANALYSIS_ADMIN secret (same as requireAdminToken).
 */
export async function requirePrivilegedAccess(
  req: Request,
): Promise<AdminAuthResult> {
  return requireAdminToken(req);
}

/**
 * Shared desk state (notices, PnL, rules, paper, broker mode/status, push
 * subscribe). Allows:
 * - dedicated ENMYAKU_* / ANALYSIS_ADMIN token (keepalive / scripts)
 * - verified Cursor identity (signed-in owner UI on private/team; owner API
 *   key when the platform issues one)
 * - httpOnly desk session cookie after server-side DESK_PASSWORD unlock
 *
 * Fails closed for unauthenticated strangers. Does not accept
 * CURSOR_API_KEY as the app admin secret. Keepalive and MT5 do not use the
 * browser password.
 */
export async function requireDeskAccess(req: Request): Promise<DeskAuthResult> {
  const admin = requireAdminToken(req);
  if (admin.ok) {
    return { ok: true, reason: admin.reason, via: "admin_token" };
  }

  const identity = await getIdentity(req);
  if (identity.verified) {
    return { ok: true, reason: "identity", via: "identity" };
  }

  let valid = false;
  try {
    valid = await deskSessionCookieValid(readCookieHeader(req));
  } catch {
    return { ok: false, reason: "session_unavailable" };
  }
  if (valid) {
    if (!isSameOriginWrite(req)) return { ok: false, reason: "cross_site" };
    return { ok: true, reason: "desk_password", via: "desk_password" };
  }

  return { ok: false, reason: "unauthorized" };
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
