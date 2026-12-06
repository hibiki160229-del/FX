export type AdminAuthResult = {
  ok: boolean;
  reason?: string;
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
    if (secrets.includes(dedicated)) {
      return { ok: true, reason: "admin_token" };
    }
    return { ok: false, reason: "invalid_admin_token" };
  }

  // Legacy: x-cursor-app-token may carry the dedicated keepalive secret value
  // (not the Cursor platform API key). Only accept an exact secret match.
  const gateHeader = req.headers.get("x-cursor-app-token")?.trim() ?? "";
  if (gateHeader && secrets.includes(gateHeader)) {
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
