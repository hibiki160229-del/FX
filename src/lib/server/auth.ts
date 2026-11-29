export type AdminAuthResult = {
  ok: boolean;
  reason?: string;
};

function configuredSecrets(): string[] {
  const raw = [
    process.env.ENMYAKU_ADMIN_TOKEN,
    process.env.ANALYSIS_ADMIN_TOKEN,
    process.env.CURSOR_API_KEY,
  ];
  return raw
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((v) => v.length > 0);
}

function tokenFromRequest(req: Request): string {
  const bearer = req.headers.get("authorization");
  if (bearer?.toLowerCase().startsWith("bearer ")) {
    return bearer.slice(7).trim();
  }
  const direct = req.headers.get("x-cursor-app-token");
  if (direct) return direct.trim();
  const alt = req.headers.get("x-enmyaku-admin-token");
  if (alt) return alt.trim();
  return "";
}

export function requireAdminToken(req: Request): AdminAuthResult {
  const secrets = configuredSecrets();
  if (secrets.length === 0) {
    return {
      ok: false,
      reason: "admin_token_not_configured",
    };
  }
  const got = tokenFromRequest(req);
  if (!got) return { ok: false, reason: "missing_admin_token" };
  if (!secrets.includes(got)) return { ok: false, reason: "invalid_admin_token" };
  return { ok: true };
}

