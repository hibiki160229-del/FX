/**
 * Device-local mirror of 固定仮損益 snapshots.
 * Survives accidental Postgres empty responses — but yields to an explicit
 * server wipeEpoch so intentional resets (and ¥100k→¥30k clean slate) stick.
 * Freezes are sticky (first write wins); uncapped like the server store.
 */

import {
  isNoticeSideFixedKey,
  isPlausiblePrice,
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
  entryPrice?: number;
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

function copyLocalRow(
  r: FixedPnlLocalRow,
  opts?: { materializeSettle?: boolean },
): FixedPnlLocalRow {
  const row: FixedPnlLocalRow = {
    key: r.key,
    title: r.title.slice(0, 240),
    when: r.when,
    zone: r.zone,
    pnl: normalizeFixedPnlYen(r.pnl),
    kind: "signal",
  };
  if (r.side) row.side = r.side;
  if (isPlausiblePrice(r.entryPrice)) row.entryPrice = r.entryPrice;
  if (typeof r.valuedAt === "number" && Number.isFinite(r.valuedAt)) {
    row.valuedAt = r.valuedAt;
  }
  if (typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt) && r.updatedAt > 0) {
    row.updatedAt = r.updatedAt;
  } else if (opts?.materializeSettle) {
    // Persist a stable settle ms so the calendar does not keep falling back
    // to notice `when` and then jumping when a freeze time arrives later.
    row.updatedAt = r.when;
  }
  return row;
}

/** Newest settle first (same order as the server list). */
function settleRank(r: FixedPnlLocalRow): number {
  return typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt) && r.updatedAt > 0
    ? r.updatedAt
    : r.when;
}

/**
 * Allow missing settle → fill, or one upgrade from notice-time stamp (`updatedAt === when`)
 * to a later real freeze time. Never move an already-distinct freeze settle.
 */
function canUpgradeSettle(prev: FixedPnlLocalRow, nextUpdatedAt: number): boolean {
  if (!(typeof nextUpdatedAt === "number" && nextUpdatedAt > 0)) return false;
  const p = prev.updatedAt;
  if (!(typeof p === "number" && p > 0)) return true;
  if (p === prev.when && nextUpdatedAt > p) return true;
  return false;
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
      .map((r) => copyLocalRow(r))
      .sort((a, b) => settleRank(b) - settleRank(a));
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
    .map((r) => copyLocalRow(r, { materializeSettle: true }))
    .sort((a, b) => settleRank(b) - settleRank(a));
  try {
    window.localStorage.setItem(FIXED_PNL_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Quota full: keep the previous mirror rather than trimming rows.
    // Postgres stays the source of truth for 合計 / カレンダー.
  }
}

/**
 * Union by key — first writer wins for freeze fields (pnl / zone / when).
 * `base` wins on conflict; `incoming` only adds missing keys.
 * Missing settle metadata on `base` is filled from `incoming` (updatedAt /
 * valuedAt / side) so legacy local rows stop flipping calendar days when a
 * sticky freeze time arrives later.
 * Desk sync passes server rows as `base` so closed-app freezes show promptly.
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
    map.set(r.key, copyLocalRow(r));
  }
  for (const r of incoming) {
    if (!isRow(r) || !isNoticeSideFixedKey(r.key, r.kind)) continue;
    if (r.when < wipeEpoch) continue;
    const next = copyLocalRow(r);
    const prev = map.get(r.key);
    if (!prev) {
      map.set(r.key, next);
      continue;
    }
    // Sticky freeze yen/zone/when; fill/upgrade settle metadata only.
    const filled: FixedPnlLocalRow = { ...prev };
    if (
      typeof next.updatedAt === "number" &&
      next.updatedAt > 0 &&
      canUpgradeSettle(filled, next.updatedAt)
    ) {
      filled.updatedAt = next.updatedAt;
    }
    if (
      !(typeof filled.valuedAt === "number" && Number.isFinite(filled.valuedAt)) &&
      typeof next.valuedAt === "number" &&
      Number.isFinite(next.valuedAt)
    ) {
      filled.valuedAt = next.valuedAt;
    }
    if (!filled.side && next.side) filled.side = next.side;
    if (!isPlausiblePrice(filled.entryPrice) && isPlausiblePrice(next.entryPrice)) {
      filled.entryPrice = next.entryPrice;
    }
    map.set(r.key, filled);
  }
  return [...map.values()].sort((a, b) => settleRank(b) - settleRank(a));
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
