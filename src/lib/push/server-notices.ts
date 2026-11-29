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

const g = globalThis as typeof globalThis & {
  __enmyakuServerNotices?: ServerSignalNotice[];
  __enmyakuPushCooldown?: Map<string, number>;
};

function notices(): ServerSignalNotice[] {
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
  return item;
}
