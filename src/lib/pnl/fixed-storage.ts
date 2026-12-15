/**
 * Device-local mirror of 固定仮損益 snapshots.
 * Survives accidental Postgres empty responses — but yields to an explicit
 * server wipeEpoch so intentional resets (and ¥100k→¥30k clean slate) stick.
 * Freezes are sticky (first write wins); history cap matches the server store.
 */

import { FIXED_PNL_HISTORY_MAX } from "@/lib/pnl/fixed-constants";
import {
  isNoticeSideFixedKey,
  normalizeFixedPnlYen,
} from "@/lib/pnl/fixed-overview";

export type FixedPnlLocalRow = {
  key: string;
  title: string;
  when: number;
  zone: "tp" | "sl";
  pnl: number;
  kind: "signal" | "position";
  side?: "long" | "short" | "buy" | "sell";
  /** Mark price at freeze — not a timestamp. */
  valuedAt?: number;
  /** First freeze write time (ms) — calendar settle day. */
  updatedAt?: number;
};

export const FIXED_PNL_STORAGE_KEY = "enmyaku.fixed-pnl.v1";
export const FIXED_PNL_WIPE_EPOCH_KEY = "enmyaku.fixed-pnl.wipe-epoch.v1";

function isRow(raw: unknown): raw is FixedPnlLocalRow {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as FixedPnlLocalRow;
  return (
    typeof r.key === "string" &&
    typeof r.title === "string" &&
    typeof r.when === "number" &&
    Number.isFinite(r.when) &&
    (r.zone === "tp" || r.zone === "sl") &&
    typeof r.pnl === "number" &&
    Number.isFinite(r.pnl) &&
    (r.kind === "signal" || r.kind === "position")
  );
}

export function loadFixedPnlWipeEpoch(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(FIXED_PNL_WIPE_EPOCH_KEY);
    const n = raw == null ? 0 : Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function saveFixedPnlWipeEpoch(epoch: number) {
  if (typeof window === "undefined") return;
  const n = Number.isFinite(epoch) && epoch > 0 ? epoch : 0;
  window.localStorage.setItem(FIXED_PNL_WIPE_EPOCH_KEY, String(n));
}

export function clearFixedPnlLocal() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(FIXED_PNL_STORAGE_KEY);
}

export function loadFixedPnlLocal(): FixedPnlLocalRow[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FIXED_PNL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const wipeEpoch = loadFixedPnlWipeEpoch();
    return parsed
      .filter(isRow)
      .filter((r) => isNoticeSideFixedKey(r.key, r.kind))
      .filter((r) => r.when >= wipeEpoch)
      .map((r) => ({
        ...r,
        kind: "signal" as const,
        pnl: normalizeFixedPnlYen(r.pnl),
      }))
      .sort((a, b) => b.when - a.when)
      .slice(0, FIXED_PNL_HISTORY_MAX);
  } catch {
    return [];
  }
}

export function saveFixedPnlLocal(items: FixedPnlLocalRow[]) {
  if (typeof window === "undefined") return;
  const wipeEpoch = loadFixedPnlWipeEpoch();
  const next = items
    .filter(isRow)
    .filter((r) => isNoticeSideFixedKey(r.key, r.kind))
    .filter((r) => r.when >= wipeEpoch)
    .map((r) => {
      const row: FixedPnlLocalRow = {
        key: r.key,
        title: r.title.slice(0, 240),
        when: r.when,
        zone: r.zone,
        pnl: normalizeFixedPnlYen(r.pnl),
        kind: "signal",
      };
      if (r.side) row.side = r.side;
      if (typeof r.valuedAt === "number" && Number.isFinite(r.valuedAt)) {
        row.valuedAt = r.valuedAt;
      }
      if (typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt)) {
        row.updatedAt = r.updatedAt;
      }
      return row;
    })
    .sort((a, b) => b.when - a.when)
    .slice(0, FIXED_PNL_HISTORY_MAX);
  window.localStorage.setItem(FIXED_PNL_STORAGE_KEY, JSON.stringify(next));
}

/**
 * Union by key — first writer wins (sticky freeze).
 * `base` is kept on conflict; `incoming` only fills missing keys.
 * Desk sync passes server rows as `base` so closed-app freezes show promptly;
 * local fills only keys the server has not stored (accidental empty remote).
 */
export function mergeFixedPnlRows(
  base: FixedPnlLocalRow[],
  incoming: FixedPnlLocalRow[],
): FixedPnlLocalRow[] {
  const wipeEpoch = loadFixedPnlWipeEpoch();
  const map = new Map<string, FixedPnlLocalRow>();
  for (const r of base) {
    if (!isRow(r) || !isNoticeSideFixedKey(r.key, r.kind)) continue;
    if (r.when < wipeEpoch) continue;
    map.set(r.key, { ...r, kind: "signal", pnl: normalizeFixedPnlYen(r.pnl) });
  }
  for (const r of incoming) {
    if (!isRow(r) || !isNoticeSideFixedKey(r.key, r.kind)) continue;
    if (r.when < wipeEpoch) continue;
    if (map.has(r.key)) continue;
    map.set(r.key, { ...r, kind: "signal", pnl: normalizeFixedPnlYen(r.pnl) });
  }
  return [...map.values()]
    .sort((a, b) => b.when - a.when)
    .slice(0, FIXED_PNL_HISTORY_MAX);
}

/**
 * Apply a server wipeEpoch: clear local rows when the server wipe is newer.
 * Returns true when local cache was cleared.
 */
export function applyFixedPnlWipeEpoch(serverEpoch: number): boolean {
  if (!Number.isFinite(serverEpoch) || serverEpoch <= 0) return false;
  const local = loadFixedPnlWipeEpoch();
  if (serverEpoch <= local) return false;
  clearFixedPnlLocal();
  saveFixedPnlWipeEpoch(serverEpoch);
  return true;
}
