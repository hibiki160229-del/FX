import { getIdentity } from "../../../cursor/identity";

export type AdminAuthResult = {
  ok: boolean;
  reason?: string;
};

/**
 * Dedicated admin / keepalive secrets only.
 * Never accept CURSOR_API_KEY here — that key opens the private-app gate and
 * must not also authorize privileged app routes (blast-radius separation).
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
 * Strict admin-token check. Fails closed when no dedicated secret is configured.
 * Does not read CURSOR_API_KEY.
 */
export function requireAdminToken(req: Request): AdminAuthResult {
  const secrets = configuredAdminSecrets();
  if (secrets.length === 0) {
    return { ok: false, reason: "admin_token_not_configured" };
  }
  // Prefer dedicated header; also accept x-cursor-app-token when its value is
  // a dedicated admin/keepalive secret (not the Cursor platform API key).
  const gateHeader = req.headers.get("x-cursor-app-token")?.trim() ?? "";
  const got = adminTokenFromRequest(req) || gateHeader;
  if (!got) return { ok: false, reason: "missing_admin_token" };
  if (!secrets.includes(got)) return { ok: false, reason: "invalid_admin_token" };
  return { ok: true, reason: "admin_token" };
}

/**
 * Privileged routes: dedicated admin/keepalive token, or a verified Cursor
 * identity (signed-in private/team viewer, or an API-key caller the gate
 * already admitted). Never open when neither is present.
 */
export async function requirePrivilegedAccess(
  req: Request,
): Promise<AdminAuthResult> {
  const secrets = configuredAdminSecrets();
  const dedicated = adminTokenFromRequest(req);

  if (dedicated) {
    if (secrets.includes(dedicated)) {
      return { ok: true, reason: "admin_token" };
    }
    return { ok: false, reason: "invalid_admin_token" };
  }

  // Optional: x-cursor-app-token may carry the dedicated keepalive secret
  // (legacy GHA). Only accept when it matches a configured admin secret —
  // never treat an unmatched value (e.g. CURSOR_API_KEY) as admin.
  const gateHeader = req.headers.get("x-cursor-app-token")?.trim() ?? "";
  if (gateHeader && secrets.includes(gateHeader)) {
    return { ok: true, reason: "admin_token" };
  }

  const identity = await getIdentity(req);
  if (identity.verified) {
    return { ok: true, reason: "cursor_identity" };
  }

  if (secrets.length === 0) {
    return { ok: false, reason: "admin_token_not_configured" };
  }
  return { ok: false, reason: "missing_admin_token" };
}
