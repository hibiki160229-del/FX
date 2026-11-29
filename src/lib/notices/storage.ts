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
          typeof n.receivedAt === "number",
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
