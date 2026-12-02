import { sql } from "@/lib/db";
import {
  checkPushEndpoint,
  checkPushKeys,
  isAllowedPushEndpoint,
} from "./endpoint";

export type StoredPushSubscription = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  expirationTime?: number | null;
};

function isValidStored(s: unknown): s is StoredPushSubscription {
  if (!s || typeof s !== "object") return false;
  const sub = s as StoredPushSubscription;
  if (!checkPushKeys(sub.keys ?? {})) return false;
  return isAllowedPushEndpoint(sub.endpoint);
}

function parsePayload(raw: unknown): StoredPushSubscription | null {
  if (typeof raw === "string") {
    try {
      return parsePayload(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  return isValidStored(raw) ? raw : null;
}

export async function listPushSubscriptions(): Promise<
  StoredPushSubscription[]
> {
  const rows = await sql<{ payload: unknown }>(
    `select payload from push_subscriptions`,
  );
  return rows
    .map((r) => parsePayload(r.payload))
    .filter((s): s is StoredPushSubscription => s != null);
}

export type UpsertResult =
  | { ok: true; count: number }
  | { ok: false; reason: string; count: number };

export async function upsertPushSubscription(
  sub: StoredPushSubscription,
): Promise<UpsertResult> {
  const count = (await listPushSubscriptions()).length;
  const ep = checkPushEndpoint(sub?.endpoint);
  if (!ep.ok) return { ok: false, reason: ep.reason, count };
  if (!checkPushKeys(sub.keys ?? {})) {
    return { ok: false, reason: "invalid_keys", count };
  }

  const normalized: StoredPushSubscription = {
    endpoint: ep.endpoint,
    keys: {
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
    },
    expirationTime: sub.expirationTime ?? null,
  };

  await sql(
    `insert into push_subscriptions (endpoint, payload, updated_at_ms)
     values ($1, $2::jsonb, $3)
     on conflict (endpoint) do update set
       payload = excluded.payload,
       updated_at_ms = excluded.updated_at_ms`,
    [normalized.endpoint, JSON.stringify(normalized), Date.now()],
  );

  // Cap to avoid unbounded growth on a personal app
  await sql(
    `delete from push_subscriptions
     where endpoint not in (
       select endpoint from push_subscriptions
       order by updated_at_ms desc
       limit 40
     )`,
  );

  const next = await listPushSubscriptions();
  return { ok: true, count: next.length };
}

export async function removePushSubscription(
  endpoint: string,
): Promise<number> {
  if (typeof endpoint !== "string" || !endpoint) {
    return (await listPushSubscriptions()).length;
  }
  const ep = checkPushEndpoint(endpoint);
  const target = ep.ok ? ep.endpoint : endpoint;
  await sql(`delete from push_subscriptions where endpoint = $1`, [target]);
  return (await listPushSubscriptions()).length;
}
