import { createHash, randomBytes } from "node:crypto";
import { sql } from "@/lib/db";
import { secretEqual } from "@/lib/server/desk-session";

const KEY = "mt5_bridge_token_hash";
const hash = (v: string) => createHash("sha256").update(v).digest("hex");

async function storedHash(): Promise<string | null> {
  const rows = await sql<{ value: string }>(`select value from desk_auth_kv where key = $1`, [KEY]);
  return rows[0]?.value ?? null;
}

export async function isMt5BridgeTokenConfigured(): Promise<boolean> {
  return (await storedHash()) != null;
}

/** Issues a new bridge-only token, replacing the previous one. Only its hash is kept. */
export async function issueMt5BridgeToken(): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await sql(
    `insert into desk_auth_kv (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    [KEY, hash(token)],
  );
  return token;
}

export async function revokeMt5BridgeToken(): Promise<void> {
  await sql(`delete from desk_auth_kv where key = $1`, [KEY]);
}

export async function requireMt5BridgeToken(req: Request): Promise<{ ok: boolean; reason?: string }> {
  const bearer = req.headers.get("authorization") ?? "";
  const presented =
    req.headers.get("x-mt5-bridge-token")?.trim() ||
    (bearer.toLowerCase().startsWith("bearer ") ? bearer.slice(7).trim() : "");
  if (!/^[0-9a-f]{64}$/.test(presented)) return { ok: false, reason: "invalid_bridge_token" };
  const expected = await storedHash();
  if (!expected || !secretEqual(hash(presented), expected)) {
    return { ok: false, reason: "invalid_bridge_token" };
  }
  return { ok: true };
}
