/** Demo-only mirror of the app's notices. Never touches the live intent queue. */
import { createHash } from "node:crypto";
import { sql } from "@/lib/db";
import { resolveLiveQuote } from "@/lib/providers/live";
import { marketState } from "@/lib/realtime/market-hours";
import { getOrCreateServerSecret, secretEqual } from "@/lib/server/desk-session";
import { DEMO_EA_STATES, DEMO_FRESH_MS, DEMO_LIMITS, DEMO_REASONS } from "./mt5-demo-config";
import { maskMt5Login } from "./mt5-config";

const KEY = "mt5_demo_key";
const MAX_BATCH = 10;
const idFor = (noticeId: string) => createHash("sha256").update(noticeId).digest("hex").slice(0, 20);
type Row = Record<string, string | number | boolean | null>;

/** Same key on every download, so fetching the file again breaks nothing. */
export const getDemoKey = () => getOrCreateServerSecret(KEY);

async function storedKey(): Promise<string | null> {
  const rows = await sql<{ value: string }>(`select value from desk_auth_kv where key = $1`, [KEY]);
  return rows[0]?.value ?? null;
}

export async function demoKeyValid(req: Request): Promise<boolean> {
  const presented = req.headers.get("x-mt5-demo-key")?.trim() ?? "";
  if (!/^[0-9a-f]{64}$/.test(presented)) return false;
  const expected = await storedKey();
  return expected != null && secretEqual(presented, expected);
}

async function loadState(): Promise<Row> {
  const [r] = await sql<Row>(`select * from mt5_demo_state where id = 'default'`);
  return r;
}

const isFresh = (r: Row, now: number) => Number(r.last_seen_ms) > now - DEMO_FRESH_MS;
const canStart = (r: Row, now: number) =>
  isFresh(r, now) && r.account_mode === "demo" && !!r.account_tag && r.ea_state !== "not_demo" && r.ea_state !== "offline";

async function cancelQueued(now: number) {
  await sql(`update mt5_demo_orders set status = 'expired', reason = 'stopped', updated_at_ms = $1 where status = 'queued'`, [now]);
}

export async function startDemo(now = Date.now()): Promise<boolean> {
  const r = await loadState();
  if (!canStart(r, now)) return false;
  await cancelQueued(now);
  await sql(
    `update mt5_demo_state set enabled = true, close_all = false, bound_account = $1 where id = 'default'`,
    [r.account_tag],
  );
  return true;
}

/** Kill switch: no new orders, and the EA keeps its positions closed until restarted. */
export async function stopDemo(now = Date.now()) {
  await sql(`update mt5_demo_state set enabled = false, close_all = true where id = 'default'`);
  await cancelQueued(now);
}

export async function revokeDemo(now = Date.now()) {
  await sql(`delete from desk_auth_kv where key = $1`, [KEY]);
  await cancelQueued(now);
  await sql(
    `update mt5_demo_state set enabled = false, close_all = false, bound_account = null, account_tag = null,
       account_mode = null, login_masked = null, server = null, ea_state = null, positions = 0,
       day_pnl_jpy = 0, last_seen_ms = 0 where id = 'default'`,
  );
}

export type DemoSignal = {
  id: string;
  title?: string;
  side: "long" | "short";
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
};

async function marketBlock(now: number): Promise<string | null> {
  const state = marketState(await resolveLiveQuote().catch(() => null), now);
  return state === "open" ? null : state === "closed" ? "market_closed" : "stale_quote";
}

/** Queues one newly recorded notice with its exact levels. */
export async function queueDemoSignal(s: DemoSignal, now = Date.now()): Promise<boolean> {
  const r = await loadState();
  if (!r.enabled) return false;
  const blocked = await marketBlock(now);
  const rows = await sql(
    `insert into mt5_demo_orders (id, notice_id, title, side, entry, stop_loss, take_profit, status, created_at_ms, updated_at_ms, reason)
     values ($1, $2, $3, $4, $5, $6, $7, $9, $8, $8, $10)
     on conflict (id) do nothing returning id`,
    [idFor(s.id), s.id, (s.title ?? "").slice(0, 120), s.side === "long" ? "buy" : "sell", s.entryPrice, s.stopLoss, s.takeProfit, now,
      blocked ? "expired" : "queued", blocked],
  );
  await sql(`delete from mt5_demo_orders where created_at_ms < $1 and status <> 'filled'`, [now - 30 * 86_400_000]);
  return rows.length > 0 && !blocked;
}

/** The app settled these notices, so the demo positions follow. */
export async function exitDemoSignals(exits: { noticeId: string; reason: "tp" | "sl" }[], now = Date.now()) {
  for (const e of exits) {
    await sql(
      `update mt5_demo_orders set exit_reason = $2, updated_at_ms = $3,
         reason = case when status = 'queued' then 'settled' else reason end,
         status = case when status = 'queued' then 'expired' else status end
       where id = $1 and status in ('queued', 'sent', 'filled')`,
      [idFor(e.noticeId), e.reason, now],
    );
  }
}

async function expireOld(now: number) {
  const cutoff = now - DEMO_LIMITS.maxSignalAgeSec * 1000;
  await sql(
    `update mt5_demo_orders set status = 'expired', updated_at_ms = $1,
       reason = case when (select last_seen_ms from mt5_demo_state where id = 'default') < created_at_ms then 'offline' else 'stale' end
     where status = 'queued' and created_at_ms < $2`,
    [now, cutoff],
  );
}

export async function demoStatus(now = Date.now()) {
  await expireOld(now);
  const r = await loadState();
  const orders = await sql<Row>(`select * from mt5_demo_orders order by created_at_ms desc, id limit 100`);
  return {
    installed: (await storedKey()) != null,
    enabled: r.enabled === true,
    closing: r.close_all === true && Number(r.positions) > 0,
    connected: isFresh(r, now),
    canStart: canStart(r, now),
    mode: r.account_mode,
    loginMasked: r.login_masked,
    server: r.server,
    state: DEMO_EA_STATES[String(r.ea_state)] ?? null,
    positions: Number(r.positions),
    dayPnlJpy: Number(r.day_pnl_jpy),
    orders: orders.map((o) => {
      const lost = o.status === "sent" && Number(o.updated_at_ms) < now - 60_000;
      const reason = lost ? "no_reply" : o.reason;
      return {
        id: String(o.id),
        title: String(o.title),
        side: o.side,
        entry: Number(o.entry),
        stopLoss: Number(o.stop_loss),
        takeProfit: Number(o.take_profit),
        fillPrice: o.fill_price != null ? Number(o.fill_price) : null,
        status: lost ? "rejected" : o.status,
        exit: o.exit_reason,
        reason: reason ? (DEMO_REASONS[String(reason)] ?? null) : null,
        at: Number(o.created_at_ms),
      };
    }),
  };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
const known = (map: Record<string, string>, v: unknown) =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(map, v) ? v : null;
const isTicket = (v: unknown): v is string => typeof v === "string" && /^[1-9][0-9]{0,19}$/.test(v);

/** Records the EA's report and answers in `key=value` lines. */
export async function syncDemo(body: Record<string, unknown>, now = Date.now()): Promise<string> {
  const mode = body.mode === "demo" || body.mode === "real" || body.mode === "contest" ? body.mode : "offline";
  const tag = mode !== "offline" && typeof body.account === "string" && /^[0-9a-f]{16,64}$/.test(body.account) ? body.account : null;
  const login = str(body.login, 32);
  let state = known(DEMO_EA_STATES, body.state) ?? "offline";
  const positions = Math.round(num(body.positions, 0, 10000) ?? 0);

  const before = await loadState();
  const sameAccount = tag != null && tag === before.bound_account && mode === "demo";
  if (before.enabled && tag != null && !sameAccount) {
    // A different or non-demo account ends the run; the owner restarts it.
    await sql(`update mt5_demo_state set enabled = false, close_all = false where id = 'default'`);
    await cancelQueued(now);
    state = "other_account";
  } else if (!before.enabled && before.ea_state === "other_account" && tag === before.account_tag) {
    state = "other_account";
  }

  const results = Array.isArray(body.results) ? (body.results.slice(0, MAX_BATCH) as Record<string, unknown>[]) : [];
  for (const res of results) {
    if (!res || typeof res.id !== "string" || !/^[0-9a-f]{20}$/.test(res.id)) continue;
    const filled = res.ok === true;
    await sql(
      `update mt5_demo_orders set status = $2, reason = $3, ticket = $4, fill_price = $5, updated_at_ms = $6
       where id = $1 and status = 'sent'`,
      [res.id, filled ? "filled" : "rejected", filled ? null : (known(DEMO_REASONS, res.reason) ?? "broker"),
        filled && isTicket(res.ticket) ? res.ticket : null, filled ? num(res.price, 0, 100000) : null, now],
    );
  }

  const [r] = await sql<Row>(
    `update mt5_demo_state set account_tag = $1, account_mode = $2, login_masked = $3, server = $4, ea_state = $5,
       positions = $6, day_pnl_jpy = $7, last_seen_ms = $8
     where id = 'default' returning enabled, close_all, bound_account`,
    [tag, mode, login ? maskMt5Login(login) : null, str(body.server, 80) || null, state, positions,
      num(body.dayPnl, -1e10, 1e10) ?? 0, now],
  );

  await expireOld(now);
  const bound = tag != null && mode === "demo" && tag === r.bound_account;
  const enabled = r.enabled === true && bound;
  const lines = [`enabled=${enabled ? 1 : 0}`, `close=${bound && r.close_all === true ? 1 : 0}`];

  if (bound && Array.isArray(body.open)) {
    const open = body.open.filter(isTicket).slice(0, 500);
    const held = await sql<Row>(`select id, ticket, exit_reason from mt5_demo_orders where status = 'filled' and ticket is not null`);
    for (const o of held) {
      if (o.ticket != null && open.includes(String(o.ticket))) {
        if (o.exit_reason) lines.push(`exit=${o.ticket}`);
      } else {
        await sql(`update mt5_demo_orders set status = 'closed', updated_at_ms = $2 where id = $1`, [o.id, now]);
      }
    }
  }

  let deliver = enabled;
  if (enabled && (await sql(`select 1 from mt5_demo_orders where status = 'queued' limit 1`)).length > 0) {
    const blocked = await marketBlock(now);
    if (blocked) {
      deliver = false;
      await sql(`update mt5_demo_orders set status = 'expired', reason = $2, updated_at_ms = $1 where status = 'queued'`, [now, blocked]);
    }
  }

  if (deliver) {
    // Claimed once and never redelivered, so a lost reply cannot double an order.
    // Sent even when the EA cannot trade, so it reports the reason.
    const claimed = await sql<Row>(
      `update mt5_demo_orders set status = 'sent', updated_at_ms = $1
       where status = 'queued' and id in (select id from mt5_demo_orders where status = 'queued' order by created_at_ms limit $2)
         and exists (select 1 from mt5_demo_state where id = 'default' and enabled)
       returning *`,
      [now, MAX_BATCH],
    );
    claimed.sort((a, b) => Number(a.created_at_ms) - Number(b.created_at_ms));
    for (const o of claimed) {
      const ttl = Math.floor(DEMO_LIMITS.maxSignalAgeSec - (now - Number(o.created_at_ms)) / 1000);
      const px = (v: unknown) => Number(v).toFixed(5);
      lines.push(`order=${[o.id, DEMO_LIMITS.symbol, o.side, px(o.entry), px(o.stop_loss), px(o.take_profit), ttl].join(",")}`);
    }
  }
  return lines.join("\n") + "\nend=1\n";
}
