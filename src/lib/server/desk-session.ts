/**
 * Public-app desk unlock. The password is checked only on the server against
 * DESK_PASSWORD. Sessions live in the database, so they can be revoked, and
 * each one is bound to the password that created it.
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/db";
import { clearCounter, hitCounter } from "./rate-counter";

export const DESK_SESSION_COOKIE = "enmyaku_desk_session";
export const DESK_DEVICE_COOKIE = "enmyaku_desk_device";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEVICE_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const HMAC_KEY_NAME = "session_hmac";

export const UNLOCK_MAX_ATTEMPTS = 8;
export const UNLOCK_WINDOW_MS = 15 * 60 * 1000;

let hmacSecretCache: string | undefined;

export function configuredDeskPassword(): string {
  return process.env.DESK_PASSWORD?.trim() ?? "";
}

export function isDeskPasswordConfigured(): boolean {
  return configuredDeskPassword().length > 0;
}

export function secretEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function deskPasswordMatches(presented: string): boolean {
  const expected = configuredDeskPassword();
  if (!expected || !presented) return false;
  return secretEqual(presented.trim(), expected);
}

/** Read a server-generated value, creating it on first use. */
export async function getOrCreateServerSecret(key: string): Promise<string> {
  const read = () =>
    sql<{ value: string }>(`select value from desk_auth_kv where key = $1`, [key]);
  const existing = await read();
  if (existing[0]?.value) return existing[0].value;
  await sql(
    `insert into desk_auth_kv (key, value) values ($1, $2) on conflict (key) do nothing`,
    [key, randomBytes(32).toString("hex")],
  );
  return (await read())[0].value;
}

async function passwordTag(purpose: string, extra = ""): Promise<string> {
  hmacSecretCache ??= await getOrCreateServerSecret(HMAC_KEY_NAME);
  return createHmac("sha256", hmacSecretCache)
    .update(JSON.stringify([purpose, configuredDeskPassword(), extra]))
    .digest("hex");
}

function hashId(id: string): string {
  return createHash("sha256").update(id).digest("hex");
}

function cookieValue(header: string | null, name: string): string {
  const match = header
    ?.split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : "";
}

export async function mintDeskSessionCookieValue(): Promise<string> {
  if (!isDeskPasswordConfigured()) throw new Error("desk password not configured");
  const id = randomBytes(32).toString("hex");
  const now = Date.now();
  const tag = await passwordTag("session");
  await sql(`delete from desk_sessions where expires_at_ms <= $1 or password_tag <> $2`, [now, tag]);
  await sql(
    `insert into desk_sessions (id_hash, password_tag, expires_at_ms) values ($1, $2, $3)`,
    [hashId(id), tag, now + SESSION_TTL_MS],
  );
  return id;
}

export async function deskSessionCookieValid(cookieHeader: string | null): Promise<boolean> {
  if (!isDeskPasswordConfigured()) return false;
  const id = cookieValue(cookieHeader, DESK_SESSION_COOKIE);
  if (!/^[0-9a-f]{64}$/.test(id)) return false;
  const rows = await sql(
    `select 1 from desk_sessions where id_hash = $1 and password_tag = $2 and expires_at_ms > $3`,
    [hashId(id), await passwordTag("session"), Date.now()],
  );
  return rows.length > 0;
}

export async function revokeDeskSession(cookieHeader: string | null): Promise<void> {
  const id = cookieValue(cookieHeader, DESK_SESSION_COOKIE);
  if (id) await sql(`delete from desk_sessions where id_hash = $1`, [hashId(id)]);
}

export async function revokeAllDeskSessions(): Promise<void> {
  await sql(`delete from desk_sessions`);
}

/**
 * Marks a browser that unlocked before. It grants no access; it only gives
 * that browser its own attempt budget, so strangers cannot lock the owner out.
 */
export async function mintDeviceCookieValue(): Promise<string> {
  const id = randomBytes(16).toString("hex");
  return `${id}.${await passwordTag("device", id)}`;
}

async function attemptKey(cookieHeader: string | null): Promise<string> {
  const [id, sig] = cookieValue(cookieHeader, DESK_DEVICE_COOKIE).split(".");
  if (id && sig && /^[0-9a-f]{32}$/.test(id) && secretEqual(sig, await passwordTag("device", id))) {
    return `unlock:device:${id}`;
  }
  // One shared bucket: client IP headers can be forged.
  return "unlock:global";
}

/** Counts the attempt before comparing, so parallel guesses cannot slip past. */
export async function attemptUnlock(
  password: string,
  cookieHeader: string | null,
): Promise<{ ok: true } | { ok: false; lockedForMs?: number }> {
  const key = await attemptKey(cookieHeader);
  const { count, resetAt } = await hitCounter(key, UNLOCK_WINDOW_MS);
  if (count > UNLOCK_MAX_ATTEMPTS) {
    return { ok: false, lockedForMs: Math.max(1000, resetAt - Date.now()) };
  }
  if (!deskPasswordMatches(password)) return { ok: false };
  await clearCounter(key);
  return { ok: true };
}

export function deskSessionCookieOptions(
  req: Request,
  maxAge = Math.floor(SESSION_TTL_MS / 1000),
): { httpOnly: true; sameSite: "lax"; path: string; secure: boolean; maxAge: number } {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const host = (req.headers.get("host") ?? new URL(req.url).host).split(":")[0];
  const local = host === "localhost" || host === "127.0.0.1";
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: proto === "https" || !local,
    maxAge,
  };
}

export const DEVICE_COOKIE_MAX_AGE = Math.floor(DEVICE_TTL_MS / 1000);

export function readCookieHeader(req: Request): string | null {
  return req.headers.get("cookie");
}

/** Cross-site check for cookie-authenticated writes. */
export function isSameOriginWrite(req: Request): boolean {
  if (req.method === "GET" || req.method === "HEAD") return true;
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin = req.headers.get("origin");
  return !!origin && origin !== "null";
}
