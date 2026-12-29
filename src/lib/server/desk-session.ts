/**
 * Public-app desk unlock. Password is checked only on the server against
 * DESK_PASSWORD (or ADMIN_PASSWORD). The browser never receives the secret.
 * Successful unlock sets an httpOnly signed cookie.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/db";

export const DESK_SESSION_COOKIE = "enmyaku_desk_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const HMAC_KEY_NAME = "session_hmac";

let schemaReady: Promise<void> | undefined;
let hmacSecretCache: string | undefined;

export function configuredDeskPassword(): string {
  const primary = process.env.DESK_PASSWORD?.trim() ?? "";
  if (primary) return primary;
  return process.env.ADMIN_PASSWORD?.trim() ?? "";
}

export function isDeskPasswordConfigured(): boolean {
  return configuredDeskPassword().length > 0;
}

function sha256Equal(a: string, b: string): boolean {
  const ha = createHmac("sha256", "enmyaku-desk-compare").update(a).digest();
  const hb = createHmac("sha256", "enmyaku-desk-compare").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function deskPasswordMatches(presented: string): boolean {
  const expected = configuredDeskPassword();
  if (!expected || !presented) return false;
  return sha256Equal(presented, expected);
}

async function ensureDeskAuthSchema(): Promise<void> {
  schemaReady ??= sql(
    `create table if not exists desk_auth_kv (
      key text primary key,
      value text not null
    )`,
  ).then(() => undefined);
  await schemaReady;
}

async function sessionHmacSecret(): Promise<string> {
  if (hmacSecretCache) return hmacSecretCache;
  await ensureDeskAuthSchema();
  const existing = await sql<{ value: string }>(
    `select value from desk_auth_kv where key = $1 limit 1`,
    [HMAC_KEY_NAME],
  );
  if (existing[0]?.value) {
    hmacSecretCache = existing[0].value;
    return hmacSecretCache;
  }
  const generated = randomBytes(32).toString("hex");
  await sql(
    `insert into desk_auth_kv (key, value) values ($1, $2)
     on conflict (key) do nothing`,
    [HMAC_KEY_NAME, generated],
  );
  const stored = await sql<{ value: string }>(
    `select value from desk_auth_kv where key = $1 limit 1`,
    [HMAC_KEY_NAME],
  );
  hmacSecretCache = stored[0]?.value || generated;
  return hmacSecretCache;
}

function signPayload(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export async function mintDeskSessionCookieValue(): Promise<string> {
  const secret = await sessionHmacSecret();
  const exp = Date.now() + SESSION_TTL_MS;
  const nonce = randomBytes(16).toString("hex");
  const payload = `${exp}.${nonce}`;
  return `${payload}.${signPayload(secret, payload)}`;
}

export async function deskSessionCookieValid(
  cookieHeader: string | null,
): Promise<boolean> {
  if (!cookieHeader) return false;
  const match = cookieHeader
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${DESK_SESSION_COOKIE}=`));
  if (!match) return false;
  const raw = decodeURIComponent(match.slice(DESK_SESSION_COOKIE.length + 1));
  const parts = raw.split(".");
  if (parts.length !== 3) return false;
  const [expRaw, nonce, sig] = parts;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  if (!nonce || !sig) return false;
  const secret = await sessionHmacSecret();
  const expected = signPayload(secret, `${expRaw}.${nonce}`);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function deskSessionCookieOptions(req: Request): {
  httpOnly: true;
  sameSite: "lax";
  path: string;
  secure: boolean;
  maxAge: number;
} {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const secure =
    proto === "https" || new URL(req.url).protocol === "https:";
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure,
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

export function readCookieHeader(req: Request): string | null {
  return req.headers.get("cookie");
}
