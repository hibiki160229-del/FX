import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import type { EntryAlert } from "@/lib/alerts";
import { ENTRY_ALERT_COOLDOWN_MS } from "@/lib/alerts";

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
const DATA_DIR = path.join(process.cwd(), ".data");
const FILE = path.join(DATA_DIR, "server-notices.json");

const g = globalThis as typeof globalThis & {
  __enmyakuServerNotices?: ServerSignalNotice[];
  __enmyakuPushCooldown?: Map<string, number>;
  __enmyakuServerNoticesLoaded?: boolean;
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

function loadFromDisk(): ServerSignalNotice[] {
  try {
    if (!existsSync(FILE)) return [];
    const raw = JSON.parse(readFileSync(FILE, "utf8")) as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(isValidNotice).slice(0, MAX);
  } catch {
    return [];
  }
}

function persist(list: ServerSignalNotice[]) {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(FILE, JSON.stringify(list.slice(0, MAX), null, 2), "utf8");
  } catch {
    // ephemeral hosts may refuse writes
  }
}

function notices(): ServerSignalNotice[] {
  if (!g.__enmyakuServerNoticesLoaded) {
    g.__enmyakuServerNotices = loadFromDisk();
    g.__enmyakuServerNoticesLoaded = true;
  }
  if (!g.__enmyakuServerNotices) g.__enmyakuServerNotices = [];
  return g.__enmyakuServerNotices;
}

function cooldown(): Map<string, number> {
  if (!g.__enmyakuPushCooldown) g.__enmyakuPushCooldown = new Map();
  return g.__enmyakuPushCooldown;
}

export function listServerNotices(): ServerSignalNotice[] {
  return [...notices()];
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

export function prependServerNotice(alert: EntryAlert): ServerSignalNotice {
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
  const list = notices();
  const next = [item, ...list.filter((n) => n.id !== item.id)].slice(0, MAX);
  g.__enmyakuServerNotices = next;
  persist(next);
  return item;
}

/** True when this id was newly inserted (not already present). */
export function hasServerNotice(id: string): boolean {
  return notices().some((n) => n.id === id);
}
