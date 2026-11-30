import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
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

const DATA_DIR = path.join(process.cwd(), ".data");
const FILE = path.join(DATA_DIR, "push-subscriptions.json");

const g = globalThis as typeof globalThis & {
  __enmyakuPushSubs?: StoredPushSubscription[];
};

function isValidStored(s: unknown): s is StoredPushSubscription {
  if (!s || typeof s !== "object") return false;
  const sub = s as StoredPushSubscription;
  if (!checkPushKeys(sub.keys ?? {})) return false;
  return isAllowedPushEndpoint(sub.endpoint);
}

function load(): StoredPushSubscription[] {
  if (g.__enmyakuPushSubs) return g.__enmyakuPushSubs;
  try {
    if (existsSync(FILE)) {
      const raw = JSON.parse(
        readFileSync(FILE, "utf8"),
      ) as StoredPushSubscription[];
      if (Array.isArray(raw)) {
        const cleaned = raw.filter(isValidStored);
        g.__enmyakuPushSubs = cleaned;
        // Drop previously stored attacker endpoints on next boot
        if (cleaned.length !== raw.length) save(cleaned);
        return cleaned;
      }
    }
  } catch {
    // ignore
  }
  g.__enmyakuPushSubs = [];
  return g.__enmyakuPushSubs;
}

function save(list: StoredPushSubscription[]) {
  g.__enmyakuPushSubs = list;
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(FILE, JSON.stringify(list, null, 2), "utf8");
  } catch {
    // ignore
  }
}

export function listPushSubscriptions(): StoredPushSubscription[] {
  return load().filter(isValidStored);
}

export type UpsertResult =
  | { ok: true; count: number }
  | { ok: false; reason: string; count: number };

export function upsertPushSubscription(
  sub: StoredPushSubscription,
): UpsertResult {
  const count = listPushSubscriptions().length;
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

  const list = load().filter((s) => s.endpoint !== normalized.endpoint);
  list.push(normalized);
  // Cap to avoid unbounded growth on a personal app
  const next = list.filter(isValidStored).slice(-40);
  save(next);
  return { ok: true, count: next.length };
}

export function removePushSubscription(endpoint: string): number {
  if (typeof endpoint !== "string" || !endpoint) {
    return listPushSubscriptions().length;
  }
  const ep = checkPushEndpoint(endpoint);
  const target = ep.ok ? ep.endpoint : endpoint;
  const next = load().filter((s) => s.endpoint !== target);
  save(next);
  return next.length;
}
