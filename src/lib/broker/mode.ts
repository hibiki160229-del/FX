/**
 * Durable demo|live account mode.
 * Selects which OANDA credential set is "active" for status / future trading.
 * Does not enable order auto-fire — AUTO_TRADE_HARD_OFF still gates that.
 */

import { sql } from "@/lib/db";
import {
  getDemoOandaCredentials,
  getLiveOandaCredentials,
  isDemoBrokerConfigured,
  isLiveBrokerConfigured,
  OANDA_DEMO_API_HOST,
  OANDA_DEMO_STREAM_HOST,
  OANDA_LIVE_API_HOST,
  OANDA_LIVE_STREAM_HOST,
} from "./config";

export type BrokerAccountMode = "demo" | "live";

export const DEFAULT_BROKER_ACCOUNT_MODE: BrokerAccountMode = "demo";

export const BROKER_MODE_ID = "default" as const;

export function isBrokerAccountMode(v: unknown): v is BrokerAccountMode {
  return v === "demo" || v === "live";
}

export function brokerModeJa(mode: BrokerAccountMode): "デモ口座" | "本口座" {
  return mode === "live" ? "本口座" : "デモ口座";
}

let ensured = false;

/** Idempotent schema for hosts that do not auto-apply migrations/*.sql. */
async function ensureTable(): Promise<void> {
  if (ensured) return;
  await sql(`
    create table if not exists broker_account_mode (
      id text primary key check (id = 'default'),
      mode text not null check (mode in ('demo', 'live')),
      updated_at_ms bigint not null
    )
  `);
  ensured = true;
}

/**
 * Load durable account mode. Defaults to demo when unset
 * (prefer try demo first).
 */
export async function loadBrokerAccountMode(): Promise<{
  mode: BrokerAccountMode;
  updatedAtMs: number | null;
}> {
  await ensureTable();
  const rows = await sql<{ mode: string; updated_at_ms: string | number }>(
    `select mode, updated_at_ms from broker_account_mode where id = $1 limit 1`,
    [BROKER_MODE_ID],
  );
  if (rows.length === 0) {
    return { mode: DEFAULT_BROKER_ACCOUNT_MODE, updatedAtMs: null };
  }
  const raw = rows[0].mode;
  const mode: BrokerAccountMode = isBrokerAccountMode(raw)
    ? raw
    : DEFAULT_BROKER_ACCOUNT_MODE;
  const n = Number(rows[0].updated_at_ms);
  return {
    mode,
    updatedAtMs: Number.isFinite(n) ? n : null,
  };
}

export async function saveBrokerAccountMode(
  mode: BrokerAccountMode,
): Promise<{ mode: BrokerAccountMode; updatedAtMs: number }> {
  await ensureTable();
  const updatedAtMs = Date.now();
  await sql(
    `insert into broker_account_mode (id, mode, updated_at_ms)
     values ($1, $2, $3)
     on conflict (id) do update set
       mode = excluded.mode,
       updated_at_ms = excluded.updated_at_ms`,
    [BROKER_MODE_ID, mode, updatedAtMs],
  );
  return { mode, updatedAtMs };
}

export type ActiveBrokerEndpoint = {
  mode: BrokerAccountMode;
  modeJa: "デモ口座" | "本口座";
  apiHost: string;
  streamHost: string;
  credentials: { token: string; accountId: string } | null;
  credentialsConfigured: boolean;
  secretsHintJa: string;
};

/**
 * Resolve active OANDA REST/stream hosts + credentials for the chosen mode.
 */
export function resolveActiveBrokerEndpoint(
  mode: BrokerAccountMode,
): ActiveBrokerEndpoint {
  if (mode === "live") {
    return {
      mode: "live",
      modeJa: "本口座",
      apiHost: OANDA_LIVE_API_HOST,
      streamHost: OANDA_LIVE_STREAM_HOST,
      credentials: getLiveOandaCredentials(),
      credentialsConfigured: isLiveBrokerConfigured(),
      secretsHintJa:
        "Cursor の App Secrets に OANDA_LIVE_API_TOKEN と OANDA_LIVE_ACCOUNT_ID を追加してください。チャットに貼らないでください。",
    };
  }
  return {
    mode: "demo",
    modeJa: "デモ口座",
    apiHost: OANDA_DEMO_API_HOST,
    streamHost: OANDA_DEMO_STREAM_HOST,
    credentials: getDemoOandaCredentials(),
    credentialsConfigured: isDemoBrokerConfigured(),
    secretsHintJa:
      "Cursor の App Secrets に OANDA_API_TOKEN と OANDA_ACCOUNT_ID（デモ／Practice）を追加してください。チャットに貼らないでください。",
  };
}

export function bothModesConfiguredSummary(): {
  demoConfigured: boolean;
  liveConfigured: boolean;
} {
  return {
    demoConfigured: isDemoBrokerConfigured(),
    liveConfigured: isLiveBrokerConfigured(),
  };
}
