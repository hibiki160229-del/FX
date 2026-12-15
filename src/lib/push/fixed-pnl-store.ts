import { sql } from "@/lib/db";
import { FIXED_PNL_HISTORY_MAX } from "@/lib/pnl/fixed-constants";
import {
  isNoticeSideFixedKey,
  normalizeFixedPnlYen,
} from "@/lib/pnl/fixed-overview";

export { FIXED_PNL_HISTORY_MAX } from "@/lib/pnl/fixed-constants";

/** Cross-device snapshot of a circle-fixed notice PnL row. */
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

/** Internal meta row — never shown in 固定仮損益 lists. */
export const FIXED_PNL_WIPE_META_KEY = "__meta:wipe_epoch__";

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

function normalizeSnapshot(row: FixedPnlSnapshot): FixedPnlSnapshot {
  return {
    ...row,
    pnl: normalizeFixedPnlYen(row.pnl),
  };
}

export async function getFixedPnlWipeEpoch(): Promise<number> {
  const rows = await sql<{ payload: unknown }>(
    `select payload from fixed_pnl_snapshots where key = $1 limit 1`,
    [FIXED_PNL_WIPE_META_KEY],
  );
  if (!rows[0]) return 0;
  const raw = rows[0].payload;
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return 0;
    }
  }
  if (!parsed || typeof parsed !== "object") return 0;
  const epoch = Number((parsed as { wipeEpoch?: unknown }).wipeEpoch);
  return Number.isFinite(epoch) && epoch > 0 ? epoch : 0;
}

async function writeWipeEpoch(wipeEpoch: number): Promise<void> {
  const payload = {
    wipeEpoch,
    updatedAt: Date.now(),
  };
  await sql(
    `insert into fixed_pnl_snapshots (key, payload, when_ms, updated_at_ms)
     values ($1, $2::jsonb, $3, $4)
     on conflict (key) do update set
       payload = excluded.payload,
       when_ms = excluded.when_ms,
       updated_at_ms = excluded.updated_at_ms`,
    [FIXED_PNL_WIPE_META_KEY, JSON.stringify(payload), wipeEpoch, Date.now()],
  );
}

/**
 * Notice-side frozen rows only (no meta, no legacy 建玉 `pos:`).
 * Integer yen; drops invalid payloads.
 */
export async function listFixedPnlSnapshots(): Promise<FixedPnlSnapshot[]> {
  const rows = await sql<{ payload: unknown }>(
    `select payload from fixed_pnl_snapshots
     where key <> $1
     order by updated_at_ms desc
     limit $2`,
    [FIXED_PNL_WIPE_META_KEY, FIXED_PNL_HISTORY_MAX * 2],
  );
  const wipeEpoch = await getFixedPnlWipeEpoch();
  return rows
    .map((r) => parsePayload(r.payload))
    .filter((n): n is FixedPnlSnapshot => n != null)
    .filter((n) => isNoticeSideFixedKey(n.key, n.kind))
    .filter((n) => n.when >= wipeEpoch)
    .map(normalizeSnapshot)
    .sort((a, b) => b.updatedAt - a.updatedAt || b.when - a.when)
    .slice(0, FIXED_PNL_HISTORY_MAX);
}

/**
 * Insert-only freeze store: once a notice-side key is frozen, pnl / zone /
 * valuedAt stay sticky. Keepalive and open-desk re-posts cannot rewrite
 * calendar day nets or 合計. Soft-trim only above FIXED_PNL_HISTORY_MAX.
 */
export async function upsertFixedPnlSnapshots(
  incoming: FixedPnlSnapshot[],
): Promise<{ count: number; upserted: number }> {
  const now = Date.now();
  const wipeEpoch = await getFixedPnlWipeEpoch();
  let upserted = 0;
  for (const raw of incoming) {
    if (!isValid(raw)) continue;
    if (!isNoticeSideFixedKey(raw.key, raw.kind)) continue;
    if (raw.when < wipeEpoch) continue;
    const next: FixedPnlSnapshot = {
      ...normalizeSnapshot(raw),
      // Keep client settle time when present; else stamp first server write.
      updatedAt:
        Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
          ? raw.updatedAt
          : now,
    };
    const prevRows = await sql<{ payload: unknown }>(
      `select payload from fixed_pnl_snapshots where key = $1 limit 1`,
      [next.key],
    );
    const prev = prevRows[0] ? parsePayload(prevRows[0].payload) : null;
    const prevNorm = prev ? normalizeSnapshot(prev) : null;
    if (prevNorm) {
      // Sticky pnl/zone/valuedAt. One settle upgrade only: notice-time stamp
      // (`updatedAt === when`, often from catch-up) → later real freeze time.
      // Stops past calendar days from staying wrong / flipping on every device.
      if (
        prevNorm.updatedAt === prevNorm.when &&
        next.updatedAt > prevNorm.updatedAt
      ) {
        const upgraded: FixedPnlSnapshot = {
          ...prevNorm,
          updatedAt: next.updatedAt,
        };
        await sql(
          `update fixed_pnl_snapshots
           set payload = $2::jsonb, updated_at_ms = $3
           where key = $1`,
          [upgraded.key, JSON.stringify(upgraded), upgraded.updatedAt],
        );
        upserted += 1;
      }
      continue;
    }
    upserted += 1;
    await sql(
      `insert into fixed_pnl_snapshots (key, payload, when_ms, updated_at_ms)
       values ($1, $2::jsonb, $3, $4)
       on conflict (key) do nothing`,
      [next.key, JSON.stringify(next), next.when, next.updatedAt],
    );
  }
  // Soft-trim by settle time (updated_at_ms), not notice when_ms — trimming by
  // notice age was deleting older-signal freezes and rewriting past day nets.
  await sql(
    `delete from fixed_pnl_snapshots
     where key <> $1
       and key not in (
         select key from fixed_pnl_snapshots
         where key <> $1
         order by updated_at_ms desc
         limit $2
       )`,
    [FIXED_PNL_WIPE_META_KEY, FIXED_PNL_HISTORY_MAX],
  );
  const list = await listFixedPnlSnapshots();
  return { count: list.length, upserted };
}

/**
 * Wipe all frozen rows (signal + legacy position) and bump wipe epoch so
 * localStorage catch-up cannot resurrect ¥100k-scale leftovers.
 * Notices with receivedAt &lt; wipeEpoch stay out of 固定仮損益 going forward.
 */
export async function clearFixedPnlSnapshots(): Promise<{
  deleted: number;
  wipeEpoch: number;
  remaining: number;
}> {
  const before = await sql<{ n: number }>(
    `select count(*)::int as n from fixed_pnl_snapshots where key <> $1`,
    [FIXED_PNL_WIPE_META_KEY],
  );
  const deleted = before[0]?.n ?? 0;
  await sql(`delete from fixed_pnl_snapshots where key <> $1`, [
    FIXED_PNL_WIPE_META_KEY,
  ]);
  const wipeEpoch = Date.now();
  await writeWipeEpoch(wipeEpoch);
  const list = await listFixedPnlSnapshots();
  return { deleted, wipeEpoch, remaining: list.length };
}
