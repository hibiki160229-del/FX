import type { EntryAlert } from "@/lib/alerts";
import { ENTRY_ALERT_COOLDOWN_MS } from "@/lib/alerts";
import { queueDemoSignal } from "@/lib/broker/mt5-demo";
import { sql } from "@/lib/db";

export type ServerSignalNotice = {
  id: string;
  side: "long" | "short";
  labelJa: "買い" | "売り";
  title: string;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
  rewardR: number;
  strength: number;
  reasons: string[];
  at: number;
  receivedAt: number;
};

const MAX = 40;

const g = globalThis as typeof globalThis & {
  __enmyakuPushCooldown?: Map<string, number>;
};

function isValidNotice(n: unknown): n is ServerSignalNotice {
  if (!n || typeof n !== "object") return false;
  const x = n as ServerSignalNotice;
  return (
    typeof x.id === "string" &&
    (x.side === "long" || x.side === "short") &&
    (x.labelJa === "買い" || x.labelJa === "売り") &&
    typeof x.title === "string" &&
    typeof x.entryPrice === "number" &&
    Number.isFinite(x.entryPrice) &&
    x.entryPrice > 0 &&
    typeof x.takeProfit === "number" &&
    Number.isFinite(x.takeProfit) &&
    typeof x.stopLoss === "number" &&
    Number.isFinite(x.stopLoss) &&
    typeof x.rewardR === "number" &&
    typeof x.strength === "number" &&
    Array.isArray(x.reasons) &&
    typeof x.at === "number" &&
    typeof x.receivedAt === "number"
  );
}

function parsePayload(raw: unknown): ServerSignalNotice | null {
  if (typeof raw === "string") {
    try {
      return parsePayload(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  return isValidNotice(raw) ? raw : null;
}

function cooldown(): Map<string, number> {
  if (!g.__enmyakuPushCooldown) g.__enmyakuPushCooldown = new Map();
  return g.__enmyakuPushCooldown;
}

export async function listServerNotices(): Promise<ServerSignalNotice[]> {
  const rows = await sql<{ payload: unknown }>(
    `select payload from server_notices
     order by received_at_ms desc
     limit $1`,
    [MAX],
  );
  return rows
    .map((r) => parsePayload(r.payload))
    .filter((n): n is ServerSignalNotice => n != null);
}

export function canAnnounceServer(key: string, now = Date.now()): boolean {
  const last = cooldown().get(key);
  return !(last != null && now - last < ENTRY_ALERT_COOLDOWN_MS);
}

export function markAnnouncedServer(key: string, now = Date.now()) {
  const map = cooldown();
  map.set(key, now);
  for (const [k, v] of map) {
    if (now - v > ENTRY_ALERT_COOLDOWN_MS * 2) map.delete(k);
  }
}

/** @deprecated Prefer canAnnounceServer + markAnnouncedServer */
export function shouldAnnounceServer(
  key: string,
  now = Date.now(),
): boolean {
  if (!canAnnounceServer(key, now)) return false;
  markAnnouncedServer(key, now);
  return true;
}

export async function hasServerNotice(id: string): Promise<boolean> {
  const rows = await sql<{ id: string }>(
    `select id from server_notices where id = $1 limit 1`,
    [id],
  );
  return rows.length > 0;
}

export async function prependServerNotice(
  alert: EntryAlert,
): Promise<ServerSignalNotice> {
  const item: ServerSignalNotice = {
    id: alert.id,
    side: alert.side,
    labelJa: alert.labelJa,
    title: alert.title,
    entryPrice: alert.entryPrice,
    takeProfit: alert.takeProfit,
    stopLoss: alert.stopLoss,
    rewardR: alert.rewardR,
    strength: alert.strength,
    reasons: alert.reasons,
    at: alert.at,
    receivedAt: Date.now(),
  };
  // do nothing on conflict — cold-wake keepalive must not rewrite receivedAt
  // or refresh timestamps for an already-announced entry.
  const inserted = await sql(
    `insert into server_notices (id, payload, received_at_ms)
     values ($1, $2::jsonb, $3)
     on conflict (id) do nothing
     returning id`,
    [item.id, JSON.stringify(item), item.receivedAt],
  );
  // Every notice the app tracks is mirrored on the MT5 demo account.
  if (inserted.length > 0) await queueDemoSignal(item).catch(() => false);
  // Cap table size
  await sql(
    `delete from server_notices
     where id not in (
       select id from server_notices
       order by received_at_ms desc
       limit $1
     )`,
    [MAX],
  );
  return item;
}

/**
 * Upsert many notices without changing receivedAt when already present.
 * Used when PC uploads its localStorage feed so phone can catch up.
 */
export async function upsertServerNotices(
  alerts: Array<{
    id: string;
    side: "long" | "short";
    labelJa: "買い" | "売り";
    title: string;
    entryPrice: number;
    takeProfit: number;
    stopLoss: number;
    rewardR: number;
    strength: number;
    reasons: string[];
    at: number;
    receivedAt?: number;
  }>,
): Promise<{ upserted: number; total: number }> {
  let upserted = 0;
  for (const alert of alerts.slice(0, MAX)) {
    const exists = await hasServerNotice(alert.id);
    if (exists) continue;
    const item: ServerSignalNotice = {
      id: alert.id,
      side: alert.side,
      labelJa: alert.labelJa,
      title: alert.title,
      entryPrice: alert.entryPrice,
      takeProfit: alert.takeProfit,
      stopLoss: alert.stopLoss,
      rewardR: alert.rewardR,
      strength: alert.strength,
      reasons: alert.reasons,
      at: alert.at,
      receivedAt:
        typeof alert.receivedAt === "number" && Number.isFinite(alert.receivedAt)
          ? alert.receivedAt
          : Date.now(),
    };
    await sql(
      `insert into server_notices (id, payload, received_at_ms)
       values ($1, $2::jsonb, $3)
       on conflict (id) do nothing`,
      [item.id, JSON.stringify(item), item.receivedAt],
    );
    upserted += 1;
  }
  await sql(
    `delete from server_notices
     where id not in (
       select id from server_notices
       order by received_at_ms desc
       limit $1
     )`,
    [MAX],
  );
  const total = (await listServerNotices()).length;
  return { upserted, total };
}
