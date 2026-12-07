/**
 * Pure 固定仮損益 overview: integer-yen rows only, notice-side keys,
 * 利益件数 + 損失件数 + flat件数 === 合計件数 and matching sums.
 */

export type FixedPnlOverviewRow = {
  key: string;
  title: string;
  when: number;
  zone: "tp" | "sl";
  pnl: number;
  kind?: "signal" | "position";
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
    map.set(r.key, {
      key: r.key,
      title: r.title,
      when: r.when,
      zone: r.zone,
      pnl,
      kind: "signal",
    });
  }

  const items = [...map.values()].sort((a, b) => b.when - a.when);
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
