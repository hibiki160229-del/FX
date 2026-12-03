/**
 * Device-local mirror of 固定仮損益 snapshots.
 * Survives Postgres wipe / republish so desk can catch-up POST to the server.
 */

export type FixedPnlLocalRow = {
  key: string;
  title: string;
  when: number;
  zone: "tp" | "sl";
  pnl: number;
  kind: "signal" | "position";
  side?: "long" | "short" | "buy" | "sell";
  valuedAt?: number;
};

export const FIXED_PNL_STORAGE_KEY = "enmyaku.fixed-pnl.v1";
const MAX = 60;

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

export function loadFixedPnlLocal(): FixedPnlLocalRow[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FIXED_PNL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isRow)
      .map((r) => ({
        ...r,
        pnl: r.pnl === 0 ? 0 : r.pnl,
      }))
      .sort((a, b) => b.when - a.when)
      .slice(0, MAX);
  } catch {
    return [];
  }
}

export function saveFixedPnlLocal(items: FixedPnlLocalRow[]) {
  if (typeof window === "undefined") return;
  const next = items
    .filter(isRow)
    .map((r) => ({
      key: r.key,
      title: r.title.slice(0, 240),
      when: r.when,
      zone: r.zone,
      pnl: r.pnl === 0 ? 0 : r.pnl,
      kind: r.kind,
      ...(r.side ? { side: r.side } : {}),
      ...(typeof r.valuedAt === "number" && Number.isFinite(r.valuedAt)
        ? { valuedAt: r.valuedAt }
        : {}),
    }))
    .sort((a, b) => b.when - a.when)
    .slice(0, MAX);
  window.localStorage.setItem(FIXED_PNL_STORAGE_KEY, JSON.stringify(next));
}

/** Union by key — `incoming` wins on conflict (usually server). */
export function mergeFixedPnlRows(
  base: FixedPnlLocalRow[],
  incoming: FixedPnlLocalRow[],
): FixedPnlLocalRow[] {
  const map = new Map<string, FixedPnlLocalRow>();
  for (const r of base) {
    if (isRow(r)) map.set(r.key, r);
  }
  for (const r of incoming) {
    if (isRow(r)) map.set(r.key, r);
  }
  return [...map.values()].sort((a, b) => b.when - a.when).slice(0, MAX);
}
