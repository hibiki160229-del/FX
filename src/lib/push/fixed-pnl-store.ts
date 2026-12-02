import { sql } from "@/lib/db";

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

function parsePayload(raw: unknown): FixedPnlSnapshot | null {
  if (typeof raw === "string") {
    try {
      return parsePayload(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  return isValid(raw) ? raw : null;
}

export async function listFixedPnlSnapshots(): Promise<FixedPnlSnapshot[]> {
  const rows = await sql<{ payload: unknown }>(
    `select payload from fixed_pnl_snapshots
     order by when_ms desc
     limit $1`,
    [MAX],
  );
  return rows
    .map((r) => parsePayload(r.payload))
    .filter((n): n is FixedPnlSnapshot => n != null)
    .sort((a, b) => b.when - a.when);
}

export async function upsertFixedPnlSnapshots(
  incoming: FixedPnlSnapshot[],
): Promise<{ count: number; upserted: number }> {
  const now = Date.now();
  let upserted = 0;
  for (const raw of incoming) {
    if (!isValid(raw)) continue;
    const next: FixedPnlSnapshot = {
      ...raw,
      updatedAt: now,
      pnl: raw.pnl === 0 ? 0 : raw.pnl,
    };
    const prevRows = await sql<{ payload: unknown }>(
      `select payload from fixed_pnl_snapshots where key = $1 limit 1`,
      [next.key],
    );
    const prev = prevRows[0] ? parsePayload(prevRows[0].payload) : null;
    if (
      !prev ||
      prev.pnl !== next.pnl ||
      prev.zone !== next.zone ||
      prev.valuedAt !== next.valuedAt
    ) {
      upserted += 1;
    }
    await sql(
      `insert into fixed_pnl_snapshots (key, payload, when_ms, updated_at_ms)
       values ($1, $2::jsonb, $3, $4)
       on conflict (key) do update set
         payload = excluded.payload,
         when_ms = excluded.when_ms,
         updated_at_ms = excluded.updated_at_ms`,
      [next.key, JSON.stringify(next), next.when, next.updatedAt],
    );
  }
  await sql(
    `delete from fixed_pnl_snapshots
     where key not in (
       select key from fixed_pnl_snapshots
       order by when_ms desc
       limit $1
     )`,
    [MAX],
  );
  const list = await listFixedPnlSnapshots();
  return { count: list.length, upserted };
}
