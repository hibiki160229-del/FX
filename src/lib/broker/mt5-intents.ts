/**
 * Durable MT5 trade intents for the Windows/VPS Python bridge.
 * Enqueue is gated by AUTO_TRADE_HARD_OFF in orders.ts — this module is storage.
 */

import { randomUUID } from "node:crypto";
import { sql } from "@/lib/db";
import { MT5_SYMBOL_USDJPY, mt5DefaultVolume } from "./mt5-config";

export type Mt5IntentAction = "place_market" | "cancel" | "close";
export type Mt5IntentSide = "buy" | "sell";
export type Mt5IntentStatus =
  | "queued"
  | "claimed"
  | "acked"
  | "failed"
  | "cancelled";

export type Mt5TradeIntent = {
  id: string;
  action: Mt5IntentAction;
  side: Mt5IntentSide | null;
  symbol: string;
  volume: number | null;
  takeProfit: number | null;
  stopLoss: number | null;
  ticket: string | null;
  status: Mt5IntentStatus;
  bridgeNote: string | null;
  mt5OrderId: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  claimedAtMs: number | null;
  ackedAtMs: number | null;
};

export type Mt5BridgeState = {
  lastHeartbeatMs: number | null;
  bridgeVersion: string | null;
  mt5LoginMasked: string | null;
  mt5Server: string | null;
  connected: boolean;
  noteJa: string | null;
  updatedAtMs: number | null;
};

type IntentRow = {
  id: string;
  action: string;
  side: string | null;
  symbol: string;
  volume: string | number | null;
  take_profit: string | number | null;
  stop_loss: string | number | null;
  ticket: string | null;
  status: string;
  bridge_note: string | null;
  mt5_order_id: string | null;
  created_at_ms: string | number;
  updated_at_ms: string | number;
  claimed_at_ms: string | number | null;
  acked_at_ms: string | number | null;
};

type StateRow = {
  last_heartbeat_ms: string | number | null;
  bridge_version: string | null;
  mt5_login_masked: string | null;
  mt5_server: string | null;
  connected: boolean | string | number;
  note_ja: string | null;
  updated_at_ms: string | number;
};

const BRIDGE_STATE_ID = "default";

let ensured = false;

async function ensureTables(): Promise<void> {
  if (ensured) return;
  await sql(`
    create table if not exists mt5_trade_intents (
      id text primary key,
      action text not null check (action in ('place_market', 'cancel', 'close')),
      side text check (side is null or side in ('buy', 'sell')),
      symbol text not null default 'USDJPY',
      volume double precision,
      take_profit double precision,
      stop_loss double precision,
      ticket text,
      status text not null check (
        status in ('queued', 'claimed', 'acked', 'failed', 'cancelled')
      ),
      bridge_note text,
      mt5_order_id text,
      created_at_ms bigint not null,
      updated_at_ms bigint not null,
      claimed_at_ms bigint,
      acked_at_ms bigint
    )
  `);
  await sql(`
    create index if not exists mt5_trade_intents_status_created_idx
      on mt5_trade_intents (status, created_at_ms)
  `);
  await sql(`
    create table if not exists mt5_bridge_state (
      id text primary key check (id = 'default'),
      last_heartbeat_ms bigint,
      bridge_version text,
      mt5_login_masked text,
      mt5_server text,
      connected boolean not null default false,
      note_ja text,
      updated_at_ms bigint not null
    )
  `);
  ensured = true;
}

function num(v: string | number | null | undefined): number | null {
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function rowToIntent(r: IntentRow): Mt5TradeIntent {
  return {
    id: r.id,
    action: r.action as Mt5IntentAction,
    side: (r.side as Mt5IntentSide | null) ?? null,
    symbol: r.symbol,
    volume: num(r.volume),
    takeProfit: num(r.take_profit),
    stopLoss: num(r.stop_loss),
    ticket: r.ticket,
    status: r.status as Mt5IntentStatus,
    bridgeNote: r.bridge_note,
    mt5OrderId: r.mt5_order_id,
    createdAtMs: num(r.created_at_ms) ?? 0,
    updatedAtMs: num(r.updated_at_ms) ?? 0,
    claimedAtMs: num(r.claimed_at_ms),
    ackedAtMs: num(r.acked_at_ms),
  };
}

export type EnqueuePlaceMarketInput = {
  side: Mt5IntentSide;
  symbol?: string;
  volume?: number;
  takeProfit?: number;
  stopLoss?: number;
};

/**
 * Insert a place_market intent (caller must already pass auto-trade gates).
 */
export async function enqueuePlaceMarketIntent(
  input: EnqueuePlaceMarketInput,
): Promise<Mt5TradeIntent> {
  await ensureTables();
  const now = Date.now();
  const id = randomUUID();
  const symbol = (input.symbol?.trim() || MT5_SYMBOL_USDJPY).replace(
    /[^A-Z0-9]/gi,
    "",
  );
  const volume =
    input.volume != null && Number.isFinite(input.volume) && input.volume > 0
      ? input.volume
      : mt5DefaultVolume();

  await sql(
    `insert into mt5_trade_intents (
      id, action, side, symbol, volume, take_profit, stop_loss, ticket,
      status, bridge_note, mt5_order_id,
      created_at_ms, updated_at_ms, claimed_at_ms, acked_at_ms
    ) values (
      $1, 'place_market', $2, $3, $4, $5, $6, null,
      'queued', null, null,
      $7, $7, null, null
    )`,
    [
      id,
      input.side,
      symbol.toUpperCase(),
      volume,
      input.takeProfit ?? null,
      input.stopLoss ?? null,
      now,
    ],
  );

  const rows = await sql<IntentRow>(
    `select * from mt5_trade_intents where id = $1 limit 1`,
    [id],
  );
  return rowToIntent(rows[0]!);
}

/**
 * Claim up to `limit` queued intents for the bridge (queued → claimed).
 */
export async function claimQueuedIntents(
  limit = 10,
): Promise<Mt5TradeIntent[]> {
  await ensureTables();
  const cap = Math.min(Math.max(1, Math.floor(limit)), 50);
  const now = Date.now();

  // Claim oldest queued rows. Two-step for PGlite + Postgres compatibility.
  const queued = await sql<IntentRow>(
    `select * from mt5_trade_intents
     where status = 'queued'
     order by created_at_ms asc
     limit $1`,
    [cap],
  );
  if (queued.length === 0) return [];

  const claimed: Mt5TradeIntent[] = [];
  for (const row of queued) {
    const updated = await sql<IntentRow>(
      `update mt5_trade_intents
       set status = 'claimed', claimed_at_ms = $2, updated_at_ms = $2
       where id = $1 and status = 'queued'
       returning *`,
      [row.id, now],
    );
    if (updated[0]) claimed.push(rowToIntent(updated[0]));
  }
  return claimed;
}

export async function ackIntent(
  id: string,
  result: {
    ok: boolean;
    mt5OrderId?: string | null;
    bridgeNote?: string | null;
  },
): Promise<Mt5TradeIntent | null> {
  await ensureTables();
  const now = Date.now();
  const status: Mt5IntentStatus = result.ok ? "acked" : "failed";
  const rows = await sql<IntentRow>(
    `update mt5_trade_intents
     set status = $2,
         mt5_order_id = coalesce($3, mt5_order_id),
         bridge_note = coalesce($4, bridge_note),
         acked_at_ms = $5,
         updated_at_ms = $5
     where id = $1 and status in ('queued', 'claimed')
     returning *`,
    [
      id,
      status,
      result.mt5OrderId ?? null,
      result.bridgeNote ?? null,
      now,
    ],
  );
  return rows[0] ? rowToIntent(rows[0]) : null;
}

export async function countIntentsByStatus(): Promise<
  Record<Mt5IntentStatus, number>
> {
  await ensureTables();
  const rows = await sql<{ status: string; n: string | number }>(
    `select status, count(*)::int as n from mt5_trade_intents group by status`,
  );
  const out: Record<Mt5IntentStatus, number> = {
    queued: 0,
    claimed: 0,
    acked: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const r of rows) {
    const s = r.status as Mt5IntentStatus;
    if (s in out) out[s] = num(r.n) ?? 0;
  }
  return out;
}

export async function loadMt5BridgeState(): Promise<Mt5BridgeState> {
  await ensureTables();
  const rows = await sql<StateRow>(
    `select last_heartbeat_ms, bridge_version, mt5_login_masked, mt5_server,
            connected, note_ja, updated_at_ms
     from mt5_bridge_state where id = $1 limit 1`,
    [BRIDGE_STATE_ID],
  );
  const r = rows[0];
  if (!r) {
    return {
      lastHeartbeatMs: null,
      bridgeVersion: null,
      mt5LoginMasked: null,
      mt5Server: null,
      connected: false,
      noteJa: null,
      updatedAtMs: null,
    };
  }
  const connected =
    r.connected === true || r.connected === "t" || r.connected === 1;
  return {
    lastHeartbeatMs: num(r.last_heartbeat_ms),
    bridgeVersion: r.bridge_version,
    mt5LoginMasked: r.mt5_login_masked,
    mt5Server: r.mt5_server,
    connected,
    noteJa: r.note_ja,
    updatedAtMs: num(r.updated_at_ms),
  };
}

export async function recordMt5Heartbeat(input: {
  bridgeVersion?: string | null;
  mt5LoginMasked?: string | null;
  mt5Server?: string | null;
  connected?: boolean;
  noteJa?: string | null;
}): Promise<Mt5BridgeState> {
  await ensureTables();
  const now = Date.now();
  await sql(
    `insert into mt5_bridge_state (
      id, last_heartbeat_ms, bridge_version, mt5_login_masked, mt5_server,
      connected, note_ja, updated_at_ms
    ) values ($1, $2, $3, $4, $5, $6, $7, $2)
    on conflict (id) do update set
      last_heartbeat_ms = excluded.last_heartbeat_ms,
      bridge_version = coalesce(excluded.bridge_version, mt5_bridge_state.bridge_version),
      mt5_login_masked = coalesce(excluded.mt5_login_masked, mt5_bridge_state.mt5_login_masked),
      mt5_server = coalesce(excluded.mt5_server, mt5_bridge_state.mt5_server),
      connected = excluded.connected,
      note_ja = coalesce(excluded.note_ja, mt5_bridge_state.note_ja),
      updated_at_ms = excluded.updated_at_ms`,
    [
      BRIDGE_STATE_ID,
      now,
      input.bridgeVersion ?? null,
      input.mt5LoginMasked ?? null,
      input.mt5Server ?? null,
      input.connected !== false,
      input.noteJa ?? null,
    ],
  );
  return loadMt5BridgeState();
}

/** Heartbeat fresher than this → UI shows ブリッジ接続中. */
export const MT5_HEARTBEAT_FRESH_MS = 90_000;

export function isMt5BridgeHeartbeatFresh(
  state: Mt5BridgeState,
  now = Date.now(),
): boolean {
  if (!state.lastHeartbeatMs) return false;
  return now - state.lastHeartbeatMs <= MT5_HEARTBEAT_FRESH_MS;
}
