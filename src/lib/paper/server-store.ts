import { sql } from "@/lib/db";
import type { PaperState } from "@/lib/types";
import { createInitialPaperState } from "./broker";
import { sanitizePaperState } from "./storage";

const ACCOUNT_ID = "default";

/**
 * Durable paper account (Postgres when DATABASE_URL is set, else PGlite).
 * Source of truth for fills that must happen while the browser is closed.
 */
export async function loadServerPaper(): Promise<PaperState> {
  const rows = await sql<{ payload: unknown }>(
    `select payload from paper_account where id = $1 limit 1`,
    [ACCOUNT_ID],
  );
  if (rows.length === 0) {
    // updatedAt=0 so the first client/server write always wins over an empty shell.
    return { ...createInitialPaperState(), updatedAt: 0 };
  }
  return (
    sanitizePaperState(rows[0].payload) ?? {
      ...createInitialPaperState(),
      updatedAt: 0,
    }
  );
}

export async function saveServerPaper(state: PaperState): Promise<PaperState> {
  const next: PaperState = {
    ...state,
    updatedAt:
      typeof state.updatedAt === "number" && Number.isFinite(state.updatedAt)
        ? state.updatedAt
        : Date.now(),
  };
  await sql(
    `insert into paper_account (id, payload, updated_at_ms)
     values ($1, $2::jsonb, $3)
     on conflict (id) do update set
       payload = excluded.payload,
       updated_at_ms = excluded.updated_at_ms`,
    [ACCOUNT_ID, JSON.stringify(next), next.updatedAt],
  );
  return next;
}

/**
 * Replace only when incoming is at least as new as the stored book.
 * On equal timestamps prefer the richer book (auto-entry vs empty shell).
 */
export async function putServerPaper(
  incoming: PaperState,
): Promise<{ paper: PaperState; accepted: boolean }> {
  const clean = sanitizePaperState(incoming);
  if (!clean) {
    return { paper: await loadServerPaper(), accepted: false };
  }
  const current = await loadServerPaper();
  if (clean.updatedAt < current.updatedAt) {
    return { paper: current, accepted: false };
  }
  if (clean.updatedAt === current.updatedAt) {
    const incomingSize = clean.positions.length + clean.history.length;
    const currentSize = current.positions.length + current.history.length;
    if (incomingSize < currentSize) {
      return { paper: current, accepted: false };
    }
  }
  const saved = await saveServerPaper(clean);
  return { paper: saved, accepted: true };
}
