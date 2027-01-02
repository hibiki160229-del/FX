/**
 * App database — Postgres when DATABASE_URL is set (published Cursor app),
 * otherwise in-memory PGlite for local / this VM.
 */
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
let pool: pg.Pool | undefined;
// Shared across Next.js bundles so every route sees one local database.
const g = globalThis as typeof globalThis & { __enmyakuLocalDb?: Promise<PGlite> };

export function hasDatabaseUrl(): boolean {
  return databaseUrl !== "";
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (databaseUrl !== "") {
    pool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    return (await pool.query(text, params)).rows as T[];
  }
  g.__enmyakuLocalDb ??= startLocal().catch((error: unknown) => {
    g.__enmyakuLocalDb = undefined;
    throw error;
  });
  return (await (await g.__enmyakuLocalDb).query<T>(text, params)).rows;
}

async function startLocal(): Promise<PGlite> {
  const db = new PGlite();
  const files = (await readdir("migrations").catch(() => []))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}
