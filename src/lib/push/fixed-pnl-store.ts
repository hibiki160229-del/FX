import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

/** Cross-device snapshot of a circle-fixed paper PnL row. */
export type FixedPnlSnapshot = {
  key: string;
  title: string;
  when: number;
  zone: "tp" | "sl";
  pnl: number;
  kind: "signal" | "position";
  side: "long" | "short" | "buy" | "sell";
  valuedAt: number;
  updatedAt: number;
};

const MAX = 60;
const DATA_DIR = path.join(process.cwd(), ".data");
const FILE = path.join(DATA_DIR, "fixed-pnl.json");

const g = globalThis as typeof globalThis & {
  __enmyakuFixedPnl?: FixedPnlSnapshot[];
  __enmyakuFixedPnlLoaded?: boolean;
};

function isValid(row: unknown): row is FixedPnlSnapshot {
  if (!row || typeof row !== "object") return false;
  const r = row as FixedPnlSnapshot;
  return (
    typeof r.key === "string" &&
    typeof r.title === "string" &&
    typeof r.when === "number" &&
    (r.zone === "tp" || r.zone === "sl") &&
    typeof r.pnl === "number" &&
    Number.isFinite(r.pnl) &&
    (r.kind === "signal" || r.kind === "position") &&
    typeof r.valuedAt === "number" &&
    typeof r.updatedAt === "number"
  );
}

function loadFromDisk(): FixedPnlSnapshot[] {
  try {
    if (!existsSync(FILE)) return [];
    const raw = JSON.parse(readFileSync(FILE, "utf8")) as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(isValid).slice(0, MAX);
  } catch {
    return [];
  }
}

function persist(list: FixedPnlSnapshot[]) {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(FILE, JSON.stringify(list.slice(0, MAX), null, 2), "utf8");
  } catch {
    // ephemeral FS
  }
}

function rows(): FixedPnlSnapshot[] {
  if (!g.__enmyakuFixedPnlLoaded) {
    g.__enmyakuFixedPnl = loadFromDisk();
    g.__enmyakuFixedPnlLoaded = true;
  }
  if (!g.__enmyakuFixedPnl) g.__enmyakuFixedPnl = [];
  return g.__enmyakuFixedPnl;
}

export function listFixedPnlSnapshots(): FixedPnlSnapshot[] {
  return [...rows()].sort((a, b) => b.when - a.when);
}

export function upsertFixedPnlSnapshots(
  incoming: FixedPnlSnapshot[],
): { count: number; upserted: number } {
  const map = new Map(rows().map((r) => [r.key, r]));
  let upserted = 0;
  const now = Date.now();
  for (const raw of incoming) {
    if (!isValid(raw)) continue;
    const next: FixedPnlSnapshot = {
      ...raw,
      updatedAt: now,
      pnl: raw.pnl === 0 ? 0 : raw.pnl,
    };
    const prev = map.get(next.key);
    if (
      !prev ||
      prev.pnl !== next.pnl ||
      prev.zone !== next.zone ||
      prev.valuedAt !== next.valuedAt
    ) {
      upserted += 1;
    }
    map.set(next.key, next);
  }
  const list = [...map.values()]
    .sort((a, b) => b.when - a.when)
    .slice(0, MAX);
  g.__enmyakuFixedPnl = list;
  persist(list);
  return { count: list.length, upserted };
}
