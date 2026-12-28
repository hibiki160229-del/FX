/**
 * Pure 固定仮損益 overview: integer-yen rows only, notice-side keys,
 * 利益件数 + 損失件数 + flat件数 === 合計件数 and matching sums.
 */

export type FixedPnlOverviewRow = {
  key: string;
  title: string;
  /** Notice receivedAt (entry/notice time) — header 合計 still uses all rows. */
  when: number;
  zone: "tp" | "sl";
  pnl: number;
  kind?: "signal" | "position";
  /**
   * Freeze/settlement time (ms) for calendar day attribution.
   * Prefer sticky `updatedAt` from the first insert; never the mark price
   * `valuedAt`. Falls back to `when` when missing (legacy local rows).
   */
  settledAt?: number;
  side?: "long" | "short";
  /** Signal entry price — optional (rows frozen before it was stored). */
  entryPrice?: number;
  /** TP/SL price the yen was frozen at (snapshot `valuedAt`). */
  exitPrice?: number;
};

export type FixedPnlOverview = {
  items: FixedPnlOverviewRow[];
  profits: FixedPnlOverviewRow[];
  losses: FixedPnlOverviewRow[];
  flat: FixedPnlOverviewRow[];
  profitSum: number;
  lossSum: number;
  total: number;
};

/** Normalize stored/display yen: finite integer, never −0. */
export function normalizeFixedPnlYen(pnl: number): number {
  if (!Number.isFinite(pnl)) return 0;
  const v = Math.round(pnl);
  return v === 0 ? 0 : v;
}

export function isNoticeSideFixedKey(
  key: string,
  kind?: "signal" | "position",
): boolean {
  if (typeof key !== "string" || key.length === 0) return false;
  if (key.startsWith("__meta:")) return false;
  if (key.startsWith("pos:")) return false;
  if (kind === "position") return false;
  return true;
}

export function summarizeFixedPnl(
  rows: FixedPnlOverviewRow[],
  opts?: { fromMs?: number },
): FixedPnlOverview {
  const fromMs = opts?.fromMs ?? Number.NEGATIVE_INFINITY;
  const map = new Map<string, FixedPnlOverviewRow>();

  for (const r of rows) {
    if (!isNoticeSideFixedKey(r.key, r.kind)) continue;
    if (!Number.isFinite(r.when) || r.when < fromMs) continue;
    if (r.zone !== "tp" && r.zone !== "sl") continue;
    const pnl = normalizeFixedPnlYen(r.pnl);
    const settledAt =
      typeof r.settledAt === "number" && Number.isFinite(r.settledAt)
        ? r.settledAt
        : undefined;
    map.set(r.key, {
      key: r.key,
      title: r.title,
      when: r.when,
      zone: r.zone,
      pnl,
      kind: "signal",
      ...(settledAt != null ? { settledAt } : {}),
      ...(r.side === "long" || r.side === "short" ? { side: r.side } : {}),
      ...(isPlausiblePrice(r.entryPrice) ? { entryPrice: r.entryPrice } : {}),
      ...(isPlausiblePrice(r.exitPrice) ? { exitPrice: r.exitPrice } : {}),
    });
  }

  // Newest settle first — history must track calendar settle-day, not notice when.
  const items = [...map.values()].sort(
    (a, b) =>
      fixedPnlSettleMs(b) - fixedPnlSettleMs(a) || b.when - a.when,
  );
  const profits = items.filter((i) => i.pnl > 0);
  const losses = items.filter((i) => i.pnl < 0);
  const flat = items.filter((i) => i.pnl === 0);
  const profitSum = profits.reduce((s, i) => s + i.pnl, 0);
  const lossSum = losses.reduce((s, i) => s + i.pnl, 0);
  const total = profitSum + lossSum;

  return { items, profits, losses, flat, profitSum, lossSum, total };
}

/** Invariant used by UI + smoke: counts and sums stay consistent. */
export function fixedOverviewConsistent(o: FixedPnlOverview): boolean {
  const countOk =
    o.profits.length + o.losses.length + o.flat.length === o.items.length;
  const sumOk = o.profitSum + o.lossSum === o.total;
  const partsOk =
    o.profits.every((i) => i.pnl > 0) &&
    o.losses.every((i) => i.pnl < 0) &&
    o.flat.every((i) => i.pnl === 0);
  return countOk && sumOk && partsOk;
}

/** Calendar day key YYYY-MM-DD in Asia/Tokyo. */
export function tokyoDayKey(ms: number): string {
  if (!Number.isFinite(ms)) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(ms));
  } catch {
    return "";
  }
}

/** Parse YYYY-MM-DD → { y, m, d } (month 1–12). */
export function parseTokyoDayKey(day: string): {
  y: number;
  m: number;
  d: number;
} | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) {
    return null;
  }
  return { y, m: mo, d };
}

/**
 * Weekday 0=Sun … 6=Sat for a Tokyo calendar Y-M-D.
 * Asia/Tokyo has no DST; noon JST = 03:00 UTC same calendar day.
 */
export function tokyoWeekday(y: number, m: number, d: number): number {
  const utc = Date.UTC(y, m - 1, d, 3, 0, 0);
  return new Date(utc).getUTCDay();
}

/**
 * FX closed Sunday (Asia/Tokyo) — daily cells stay blank.
 * Saturday morning Asia/Tokyo still trades, so Sat is included.
 */
export function isTokyoFxClosedDay(day: string): boolean {
  const p = parseTokyoDayKey(day);
  if (!p) return false;
  return tokyoWeekday(p.y, p.m, p.d) === 0;
}

/** @deprecated Prefer isTokyoFxClosedDay (Sunday-only). Kept as Sunday alias. */
export function isTokyoWeekendDay(day: string): boolean {
  return isTokyoFxClosedDay(day);
}

/** Settle/freeze ms for calendar day — never mark-price `valuedAt`. */
export function fixedPnlSettleMs(row: FixedPnlOverviewRow): number {
  if (typeof row.settledAt === "number" && Number.isFinite(row.settledAt)) {
    return row.settledAt;
  }
  return row.when;
}

export type FixedPnlDailyTotal = {
  /** YYYY-MM-DD Asia/Tokyo (Mon–Sat; Sunday skipped) */
  day: string;
  profitSum: number;
  lossSum: number;
  /** profitSum + lossSum (integer yen) — UI shows this alone */
  net: number;
  count: number;
};

/**
 * Bucket notice-side fixed rows by Asia/Tokyo calendar day of
 * freeze/settlement (`settledAt` / sticky `updatedAt`), not notice `when`.
 * Skips Sunday (FX closed). Saturday nets are included.
 */
export function groupFixedPnlByTokyoDay(
  rows: FixedPnlOverviewRow[],
): FixedPnlDailyTotal[] {
  const map = new Map<string, FixedPnlDailyTotal>();

  for (const r of rows) {
    const day = fixedPnlCalendarDay(r);
    if (!day) continue;
    const pnl = normalizeFixedPnlYen(r.pnl);
    const cur = map.get(day) ?? {
      day,
      profitSum: 0,
      lossSum: 0,
      net: 0,
      count: 0,
    };
    if (pnl > 0) cur.profitSum += pnl;
    else if (pnl < 0) cur.lossSum += pnl;
    cur.net = cur.profitSum + cur.lossSum;
    cur.count += 1;
    map.set(day, cur);
  }

  return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/**
 * Calendar cell a row is counted in (Asia/Tokyo settle day), or "" when it is
 * not on the calendar (non notice-side key, bad settle ms, Sunday).
 * Single source for both day nets and the day-detail list.
 */
export function fixedPnlCalendarDay(row: FixedPnlOverviewRow): string {
  if (!isNoticeSideFixedKey(row.key, row.kind)) return "";
  const settleMs = fixedPnlSettleMs(row);
  if (!Number.isFinite(settleMs)) return "";
  const day = tokyoDayKey(settleMs);
  if (!day || isTokyoFxClosedDay(day)) return "";
  return day;
}

/** Rows making up one calendar day's net, oldest 決済 first. */
export function fixedPnlRowsForTokyoDay(
  rows: FixedPnlOverviewRow[],
  day: string,
): FixedPnlOverviewRow[] {
  if (!day) return [];
  return rows
    .filter((r) => fixedPnlCalendarDay(r) === day)
    .sort(
      (a, b) =>
        fixedPnlSettleMs(a) - fixedPnlSettleMs(b) ||
        a.when - b.when ||
        a.key.localeCompare(b.key),
    );
}

/** USDJPY-scale price guard — legacy rows stored a timestamp in `valuedAt`. */
export function isPlausiblePrice(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n < 1_000_000;
}

/**
 * Entry price for display: stored value, else back out of the frozen yen
 * (pnl = (exit − entry) × dir × lots × notional). Exact to display precision
 * because yen are rounded to the integer.
 */
export function fixedPnlEntryPrice(
  row: FixedPnlOverviewRow,
  lotNotionalJpy: number,
  lots = 1,
): number | null {
  if (isPlausiblePrice(row.entryPrice)) return row.entryPrice;
  if (!isPlausiblePrice(row.exitPrice)) return null;
  if (row.side !== "long" && row.side !== "short") return null;
  const scale = lots * lotNotionalJpy;
  if (!(scale > 0)) return null;
  const dir = row.side === "long" ? 1 : -1;
  const entry = row.exitPrice - normalizeFixedPnlYen(row.pnl) / (dir * scale);
  return isPlausiblePrice(entry) ? entry : null;
}

/** Today as YYYY-MM-DD in Asia/Tokyo. */
export function tokyoTodayKey(nowMs = Date.now()): string {
  return tokyoDayKey(nowMs);
}
