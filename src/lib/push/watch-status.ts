import { sql } from "@/lib/db";

export type WatchStatus = {
  lastTickAt: number;
  fired?: number;
  fixedUpserted?: number;
  paperOpened?: number;
  paperClosed?: number;
  mark?: number | null;
};

const ROW_ID = 1;

export async function loadWatchStatus(): Promise<WatchStatus | null> {
  const rows = await sql<{ last_tick_at_ms: string | number; payload: unknown }>(
    `select last_tick_at_ms, payload from watch_status where id = $1 limit 1`,
    [ROW_ID],
  );
  if (rows.length === 0) return null;
  const at = Number(rows[0].last_tick_at_ms);
  if (!Number.isFinite(at) || at <= 0) return null;
  const raw = rows[0].payload;
  let payload: Record<string, unknown> = {};
  if (typeof raw === "string") {
    try {
      payload = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      payload = {};
    }
  } else if (raw && typeof raw === "object") {
    payload = raw as Record<string, unknown>;
  }
  return {
    lastTickAt: at,
    fired: typeof payload.fired === "number" ? payload.fired : undefined,
    fixedUpserted:
      typeof payload.fixedUpserted === "number"
        ? payload.fixedUpserted
        : undefined,
    paperOpened:
      typeof payload.paperOpened === "number" ? payload.paperOpened : undefined,
    paperClosed:
      typeof payload.paperClosed === "number" ? payload.paperClosed : undefined,
    mark:
      typeof payload.mark === "number" && Number.isFinite(payload.mark)
        ? payload.mark
        : null,
  };
}

export async function saveWatchStatus(
  partial: Omit<WatchStatus, "lastTickAt"> & { lastTickAt?: number },
): Promise<WatchStatus> {
  const lastTickAt = partial.lastTickAt ?? Date.now();
  const next: WatchStatus = {
    lastTickAt,
    fired: partial.fired,
    fixedUpserted: partial.fixedUpserted,
    paperOpened: partial.paperOpened,
    paperClosed: partial.paperClosed,
    mark: partial.mark ?? null,
  };
  await sql(
    `insert into watch_status (id, last_tick_at_ms, payload)
     values ($1, $2, $3::jsonb)
     on conflict (id) do update set
       last_tick_at_ms = excluded.last_tick_at_ms,
       payload = excluded.payload`,
    [ROW_ID, next.lastTickAt, JSON.stringify(next)],
  );
  return next;
}
