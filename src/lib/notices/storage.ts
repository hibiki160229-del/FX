import type { EntryAlert } from "@/lib/alerts";
import {
  NOTICE_MAX_ITEMS,
  NOTICE_STORAGE_KEY,
  type SignalNotice,
} from "./types";

export function loadNotices(): SignalNotice[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(NOTICE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SignalNotice[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (n) =>
          n &&
          typeof n.id === "string" &&
          (n.side === "long" || n.side === "short") &&
          typeof n.receivedAt === "number" &&
          typeof n.entryPrice === "number" &&
          Number.isFinite(n.entryPrice) &&
          n.entryPrice > 0 &&
          typeof n.takeProfit === "number" &&
          Number.isFinite(n.takeProfit) &&
          typeof n.stopLoss === "number" &&
          Number.isFinite(n.stopLoss) &&
          typeof n.title === "string",
      )
      .slice(0, NOTICE_MAX_ITEMS);
  } catch {
    return [];
  }
}

export function saveNotices(items: SignalNotice[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    NOTICE_STORAGE_KEY,
    JSON.stringify(items.slice(0, NOTICE_MAX_ITEMS)),
  );
}

export function alertToNotice(alert: EntryAlert): SignalNotice {
  return {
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
    read: false,
  };
}

/** Prepend if new id; returns next list + whether anything changed. */
export function prependNotice(
  items: SignalNotice[],
  alert: EntryAlert,
): { items: SignalNotice[]; added: boolean } {
  if (items.some((n) => n.id === alert.id)) {
    return { items, added: false };
  }
  const next = [alertToNotice(alert), ...items].slice(0, NOTICE_MAX_ITEMS);
  saveNotices(next);
  return { items: next, added: true };
}

export function markAllNoticesRead(items: SignalNotice[]): SignalNotice[] {
  const next = items.map((n) => (n.read ? n : { ...n, read: true }));
  saveNotices(next);
  return next;
}

export function clearNotices(): SignalNotice[] {
  saveNotices([]);
  return [];
}

export function unreadCount(items: SignalNotice[]): number {
  return items.reduce((n, i) => n + (i.read ? 0 : 1), 0);
}

/** Merge server-watched signals into the local お知らせ feed. */
export function mergeRemoteNotices(
  local: SignalNotice[],
  remote: Array<{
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
  }>,
): { items: SignalNotice[]; added: number } {
  const map = new Map(local.map((n) => [n.id, n]));
  let added = 0;
  for (const r of remote) {
    if (map.has(r.id)) continue;
    map.set(r.id, { ...r, read: false });
    added += 1;
  }
  if (added === 0) return { items: local, added: 0 };
  const next = [...map.values()]
    .sort((a, b) => b.receivedAt - a.receivedAt)
    .slice(0, NOTICE_MAX_ITEMS);
  saveNotices(next);
  return { items: next, added };
}
