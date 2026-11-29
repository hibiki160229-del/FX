import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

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

function load(): StoredPushSubscription[] {
  if (g.__enmyakuPushSubs) return g.__enmyakuPushSubs;
  try {
    if (existsSync(FILE)) {
      const raw = JSON.parse(
        readFileSync(FILE, "utf8"),
      ) as StoredPushSubscription[];
      if (Array.isArray(raw)) {
        g.__enmyakuPushSubs = raw.filter((s) => s?.endpoint && s?.keys);
        return g.__enmyakuPushSubs;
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
  return [...load()];
}

export function upsertPushSubscription(sub: StoredPushSubscription): number {
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
    return listPushSubscriptions().length;
  }
  const list = load().filter((s) => s.endpoint !== sub.endpoint);
  list.push(sub);
  // Cap to avoid unbounded growth on a personal app
  const next = list.slice(-40);
  save(next);
  return next.length;
}

export function removePushSubscription(endpoint: string): number {
  const next = load().filter((s) => s.endpoint !== endpoint);
  save(next);
  return next.length;
}
