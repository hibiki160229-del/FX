import { sql } from "@/lib/db";
import type { PaperState } from "@/lib/types";
import { createInitialPaperState, paperBookSize } from "./broker";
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
    return createInitialPaperState();
  }
  return sanitizePaperState(rows[0].payload) ?? createInitialPaperState();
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
  const incomingSize = paperBookSize(clean);
  const currentSize = paperBookSize(current);
  // Never let an empty/newer local shell wipe a richer durable book
  // (common after republish when localStorage was reset but Postgres still
  // had history — or the reverse catch-up path).
  if (incomingSize === 0 && currentSize > 0) {
    return { paper: current, accepted: false };
  }
  if (clean.updatedAt < current.updatedAt) {
    return { paper: current, accepted: false };
  }
  if (clean.updatedAt === current.updatedAt && incomingSize < currentSize) {
    return { paper: current, accepted: false };
  }
  // Newer but thinner: keep the richer book (always-on may recreate a sparse
  // book after a wipe while the device still holds past history).
  if (clean.updatedAt > current.updatedAt && incomingSize < currentSize) {
    return { paper: current, accepted: false };
  }
  const saved = await saveServerPaper(clean);
  return { paper: saved, accepted: true };
}
