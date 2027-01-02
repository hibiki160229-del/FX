import { randomBytes, randomUUID } from "node:crypto";
import { ANALYSIS_INTERVAL_MS } from "@/lib/analysis/loop-config";
import { startAnalysisScheduler, tickAnalysis } from "@/lib/analysis/scheduler";
import { sql } from "@/lib/db";
import {
  startSignalWatcher,
  tickFloatingPnl,
  tickSignalWatch,
  type SignalTickResult,
} from "@/lib/push/signal-watcher";
import { getOrCreateServerSecret, secretEqual } from "./desk-session";

const TOKEN_KEY = "cron_tick_token";
const LEASE_MS = 90_000;
/** Under cron-job.org's 30 second timeout. */
export const CRON_DEADLINE_MS = 24_000;
const FULL_EVERY_MS = 5 * 60_000 - 10_000;
/** Repeats inside this gap are acknowledged without doing work. */
const MIN_GAP_MS = { primary: 40_000, backup: 150_000 } as const;

export type CronSource = keyof typeof MIN_GAP_MS;

/** Generated on the server. It opens only /api/cron/tick. */
export function getCronToken(): Promise<string> {
  return getOrCreateServerSecret(TOKEN_KEY);
}

export async function rotateCronToken(): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await sql(
    `insert into desk_auth_kv (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    [TOKEN_KEY, token],
  );
  return token;
}

export async function cronTokenValid(req: Request): Promise<boolean> {
  const header = req.headers.get("authorization") ?? "";
  const presented =
    req.headers.get("x-enmyaku-tick-token")?.trim() ||
    (header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "");
  if (!/^[0-9a-f]{64}$/.test(presented)) return false;
  return secretEqual(presented, await getCronToken());
}

type Row = Record<string, string | number | null>;

export async function readCronStatus() {
  const [r] = await sql<Row>(`select * from cron_tick_state where id = 'default'`);
  return {
    lastOkAt: Number(r?.last_ok_ms ?? 0) || null,
    lastSource: (r?.last_source as string | null) ?? null,
    lastError: (r?.last_error as string | null) ?? null,
    lastErrorAt: Number(r?.last_error_ms ?? 0) || null,
  };
}

export type CronOutcome = {
  status: number;
  body: Record<string, unknown>;
  /** Work that may outlive the response. */
  background?: Promise<unknown>;
};

type Deps = {
  full: () => Promise<SignalTickResult>;
  light: () => Promise<SignalTickResult>;
  analysis: () => Promise<unknown>;
  deadlineMs: number;
};

const defaultDeps: Deps = {
  full: () => {
    startSignalWatcher();
    return tickSignalWatch();
  },
  light: () => {
    startSignalWatcher();
    return tickFloatingPnl();
  },
  analysis: async () => {
    startAnalysisScheduler();
    await tickAnalysis({ includeWeb: true, autoPromote: true });
  },
  deadlineMs: CRON_DEADLINE_MS,
};

export async function runCronTick(
  source: CronSource,
  deps: Deps = defaultDeps,
): Promise<CronOutcome> {
  const owner = randomUUID();
  const now = Date.now();
  const [lease] = await sql<Row>(
    `update cron_tick_state set lease_owner = $1, lease_until_ms = $2
     where id = 'default' and lease_until_ms <= $3 and last_ok_ms <= $4
     returning last_full_ms, last_analysis_ms`,
    [owner, now + LEASE_MS, now, now - MIN_GAP_MS[source]],
  );
  if (!lease) {
    const [r] = await sql<Row>(`select last_ok_ms, last_error from cron_tick_state where id = 'default'`);
    if (!r) return { status: 500, body: { ok: false, error: "state_missing" } };
    const fresh = Number(r.last_ok_ms) > now - MIN_GAP_MS[source];
    if (!fresh && r.last_error) {
      return { status: 503, body: { ok: false, error: "retry_in_progress" } };
    }
    return { status: 200, body: { ok: true, skipped: fresh ? "recent" : "running" } };
  }

  const full = now - Number(lease.last_full_ms) >= FULL_EVERY_MS;
  const fail = async (error: string): Promise<CronOutcome> => {
    await sql(
      `update cron_tick_state set lease_owner = null, lease_until_ms = 0, last_error = $2, last_error_ms = $3
       where id = 'default' and lease_owner = $1`,
      [owner, error, Date.now()],
    ).catch(() => {});
    return { status: 503, body: { ok: false, error } };
  };

  const work = (async (): Promise<CronOutcome> => {
    try {
      const r = await (full ? deps.full() : deps.light());
      if (r.mark == null) return await fail("price_unavailable");
      if (full && r.intervals.length === 0) return await fail("bars_unavailable");
      const done = Date.now();
      await sql(
        `update cron_tick_state set lease_owner = null, lease_until_ms = 0, last_ok_ms = $2,
           last_full_ms = case when $3 then $2 else last_full_ms end,
           last_source = $4, last_error = null
         where id = 'default' and lease_owner = $1`,
        [owner, done, full, source],
      );
      return {
        status: 200,
        body: { ok: true, mode: full ? "full" : "light", fired: r.fired, settled: r.fixedUpserted },
      };
    } catch {
      return fail("tick_failed");
    }
  })();

  // Analysis can take longer than the caller's timeout, so it never blocks.
  let analysis: Promise<unknown> = Promise.resolve();
  if (now - Number(lease.last_analysis_ms) >= ANALYSIS_INTERVAL_MS - 10_000) {
    await sql(`update cron_tick_state set last_analysis_ms = $1 where id = 'default'`, [now]).catch(() => {});
    analysis = deps.analysis().catch(() => {});
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<CronOutcome>((resolve) => {
    timer = setTimeout(
      () => resolve({ status: 504, body: { ok: false, error: "timeout" } }),
      deps.deadlineMs,
    );
  });
  const outcome = await Promise.race([work, timeout]);
  clearTimeout(timer);
  return { ...outcome, background: Promise.allSettled([work, analysis]) };
}
