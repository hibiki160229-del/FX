/**
 * Public-app desk unlock. The password is checked only on the server against
 * DESK_PASSWORD. Sessions live in the database, so they can be revoked, and
 * each one is bound to the password that created it.
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/db";
import { hasLeadingZeroBits, type UnlockChallenge, type UnlockProof } from "@/lib/unlock-proof";
import { clearCounter, counterResetAt, takeAttempt } from "./rate-counter";

export const DESK_SESSION_COOKIE = "enmyaku_desk_session";
export const DESK_DEVICE_COOKIE = "enmyaku_desk_device";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEVICE_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const HMAC_KEY_NAME = "session_hmac";

export const UNLOCK_MAX_ATTEMPTS = 8;
/** Upper bound on stored visitor counters. */
export const UNLOCK_MAX_TRACKED = 2000;
export const UNLOCK_WINDOW_MS = 15 * 60 * 1000;
/** Attempts across all new browsers before each further one costs proof of work. */
export const UNLOCK_SHARED_BUDGET = 40;
const SHARED_KEY = "unlock:shared";
const PROOF_BITS = 18;
const PROOF_TTL_MS = 3 * 60 * 1000;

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
  if (/^[0-9a-f]{64}$/.test(id)) await sql(`delete from desk_sessions where id_hash = $1`, [hashId(id)]);
}

export async function revokeAllDeskSessions(): Promise<void> {
  await sql(`delete from desk_sessions`);
}

/**
 * Marks a browser that unlocked before. It grants no access; it only gives
 * that browser its own attempt budget.
 */
export async function mintDeviceCookieValue(): Promise<string> {
  const id = randomBytes(16).toString("hex");
  return `${id}.${await passwordTag("device", id)}`;
}

async function knownDevice(cookieHeader: string | null): Promise<string | null> {
  const [id, sig] = cookieValue(cookieHeader, DESK_DEVICE_COOKIE).split(".");
  if (id && sig && /^[0-9a-f]{32}$/.test(id) && secretEqual(sig, await passwordTag("device", id))) {
    return id;
  }
  return null;
}

type Local = { count: number; resetAt: number };
const g = globalThis as typeof globalThis & { __enmyakuUnlockLocal?: Map<string, Local> };

function localCounts(now: number): Map<string, Local> {
  const map = (g.__enmyakuUnlockLocal ??= new Map());
  if (map.size > 10_000) {
    for (const [k, v] of map) if (v.resetAt <= now) map.delete(k);
    if (map.size > 10_000) map.delete(map.keys().next().value as string);
  }
  return map;
}

async function hasRoomFor(key: string, now: number): Promise<boolean> {
  await sql(`delete from rate_counters where key like 'unlock:%' and window_start_ms <= $1`, [now - UNLOCK_WINDOW_MS]);
  const [row] = await sql<{ n: number; mine: number }>(
    `select count(*)::int as n, count(*) filter (where key = $1)::int as mine
     from rate_counters where key like 'unlock:ip:%'`,
    [key],
  );
  return Number(row.mine) > 0 || Number(row.n) < UNLOCK_MAX_TRACKED;
}

async function newChallenge(key: string, now: number): Promise<UnlockChallenge> {
  const body = `${randomBytes(12).toString("hex")}.${now + PROOF_TTL_MS}`;
  return { challenge: `${body}.${await passwordTag("proof", `${key}:${body}`)}`, bits: PROOF_BITS };
}

/** Returns the id of a valid solved challenge, or null. Reads no database. */
async function solvedChallenge(key: string, proof: UnlockProof | undefined, now: number): Promise<string | null> {
  if (!proof) return null;
  const m = /^([0-9a-f]{24})\.(\d{13})\.([0-9a-f]{64})$/.exec(proof.challenge);
  if (!m || !/^\d{1,12}$/.test(proof.nonce) || Number(m[2]) <= now) return null;
  if (!secretEqual(m[3], await passwordTag("proof", `${key}:${m[1]}.${m[2]}`))) return null;
  const hash = createHash("sha256").update(`${proof.challenge}:${proof.nonce}`).digest();
  return hasLeadingZeroBits(hash, PROOF_BITS) ? m[1] : null;
}

async function sharedBudgetSpent(now: number): Promise<boolean> {
  const rows = await sql(
    `select 1 from rate_counters where key = $1 and window_start_ms > $2 and count >= $3`,
    [SHARED_KEY, now - UNLOCK_WINDOW_MS, UNLOCK_SHARED_BUDGET],
  );
  return rows.length > 0;
}

/**
 * Limits attempts per visitor, so one visitor cannot lock out another.
 * Blocked visitors are turned away in memory before any database write.
 * When attempts across many addresses pass a shared budget, new browsers
 * must solve a single-use proof of work for each attempt; nobody is locked out.
 * The attempt is counted before comparing, so parallel guesses cannot slip past.
 */
export async function attemptUnlock(
  password: string,
  cookieHeader: string | null,
  visitor: string,
  proof?: UnlockProof,
): Promise<{ ok: true } | { ok: false; lockedForMs?: number; challenge?: UnlockChallenge }> {
  const now = Date.now();
  const locked = (resetAt: number) => ({ ok: false as const, lockedForMs: Math.max(1000, resetAt - now) });
  const device = await knownDevice(cookieHeader);
  const key = device ? `unlock:device:${device}` : `unlock:ip:${await passwordTag("visitor", visitor)}`;

  const local = localCounts(now);
  let mine = local.get(key);
  if (!mine || mine.resetAt <= now) {
    mine = { count: 0, resetAt: now + UNLOCK_WINDOW_MS };
    local.set(key, mine);
  }
  if (mine.count >= UNLOCK_MAX_ATTEMPTS) return locked(mine.resetAt);
  mine.count += 1;
  const askProof = async () => {
    mine.count -= 1;
    return { ok: false as const, challenge: await newChallenge(key, now) };
  };

  let proofId: string | null = null;
  if (!device) {
    proofId = await solvedChallenge(key, proof, now);
    if (!proofId && (await sharedBudgetSpent(now))) return askProof();
  }

  // Past the storage bound, only the in-memory per-visitor limit applies
  // (alongside the shared proof of work), so a flood cannot shut out a new address.
  const stored = device != null || (await hasRoomFor(key, now));
  if (stored && (await takeAttempt(key, UNLOCK_MAX_ATTEMPTS, UNLOCK_WINDOW_MS, now)) == null) {
    mine.count = UNLOCK_MAX_ATTEMPTS;
    mine.resetAt = await counterResetAt(key, UNLOCK_WINDOW_MS);
    return locked(mine.resetAt);
  }
  if (!device && (await takeAttempt(SHARED_KEY, UNLOCK_SHARED_BUDGET, UNLOCK_WINDOW_MS, now)) == null) {
    if (!proofId || (await takeAttempt(`unlock:proof:${proofId}`, 1, UNLOCK_WINDOW_MS, now)) == null) {
      return askProof();
    }
  }
  if (!deskPasswordMatches(password)) return { ok: false };
  local.delete(key);
  if (stored) await clearCounter(key);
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
