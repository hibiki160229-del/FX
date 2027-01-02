import { sql } from "@/lib/db";

/** Atomically add `cost` to a fixed-window counter shared by all instances. */
export async function hitCounter(
  key: string,
  windowMs: number,
  cost = 1,
  now = Date.now(),
): Promise<{ count: number; resetAt: number }> {
  const rows = await sql<{ count: number; window_start_ms: string | number }>(
    `insert into rate_counters (key, window_start_ms, count) values ($1, $2, $3)
     on conflict (key) do update set
       count = case when rate_counters.window_start_ms <= $4 then $3 else rate_counters.count + $3 end,
       window_start_ms = case when rate_counters.window_start_ms <= $4 then $2 else rate_counters.window_start_ms end
     returning count, window_start_ms`,
    [key, now, cost, now - windowMs],
  );
  return {
    count: Number(rows[0].count),
    resetAt: Number(rows[0].window_start_ms) + windowMs,
  };
}

export async function clearCounter(key: string): Promise<void> {
  await sql(`delete from rate_counters where key = $1`, [key]);
}
