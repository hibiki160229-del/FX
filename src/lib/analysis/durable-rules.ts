import { sql } from "@/lib/db";
import type { SignalRuleSet } from "@/lib/signals";
import { isRuleSet } from "./storage";

const RULES_ID = "default";

let ensured = false;

/** Idempotent schema for hosts that do not auto-apply migrations/*.sql. */
async function ensureTable(): Promise<void> {
  if (ensured) return;
  await sql(`
    create table if not exists analysis_active_rules (
      id text primary key check (id = 'default'),
      payload jsonb not null,
      updated_at_ms bigint not null
    )
  `);
  ensured = true;
}

/**
 * Durable activeRuleSet (Postgres when DATABASE_URL is set, else PGlite).
 * Source of truth for user adopt + auto-promote stickies across restarts.
 */
export async function loadDurableActiveRuleSet(): Promise<SignalRuleSet | null> {
  await ensureTable();
  const rows = await sql<{ payload: unknown }>(
    `select payload from analysis_active_rules where id = $1 limit 1`,
    [RULES_ID],
  );
  if (rows.length === 0) return null;
  const raw = rows[0].payload;
  const parsed =
    typeof raw === "string"
      ? (JSON.parse(raw) as unknown)
      : (raw as unknown);
  if (!isRuleSet(parsed)) return null;
  return parsed;
}

export async function saveDurableActiveRuleSet(
  ruleSet: SignalRuleSet,
): Promise<void> {
  await ensureTable();
  const updatedAt = Date.now();
  await sql(
    `insert into analysis_active_rules (id, payload, updated_at_ms)
     values ($1, $2::jsonb, $3)
     on conflict (id) do update set
       payload = excluded.payload,
       updated_at_ms = excluded.updated_at_ms`,
    [RULES_ID, JSON.stringify(ruleSet), updatedAt],
  );
}
