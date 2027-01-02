/** Demo-only order queue. Never touches the live intent queue. */
import { createHash } from "node:crypto";
import { sql } from "@/lib/db";
import { getOrCreateServerSecret, secretEqual } from "@/lib/server/desk-session";
import { DEMO_EA_STATES, DEMO_FRESH_MS, DEMO_LIMITS, DEMO_REASONS, planDemoOrder, type DemoSignal } from "./mt5-demo-config";
import { maskMt5Login } from "./mt5-config";

const KEY = "mt5_demo_key";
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

/** Called only with signals the server computed. Returns true when queued. */
export async function queueDemoSignal(s: DemoSignal, barSec: number, now = Date.now()): Promise<boolean> {
  const r = await loadState();
  if (!r.enabled || !isFresh(r, now)) return false;
  const plan = planDemoOrder(s, barSec, now);
  if (!plan) return false;
  const id = createHash("sha256").update(s.id).digest("hex").slice(0, 20);
  const inserted = await sql(
    `insert into mt5_demo_orders (id, side, entry, stop_loss, take_profit, units, status, created_at_ms, updated_at_ms)
     select $1, $2, $3, $4, $5, $6, 'queued', $7, $7
     where not exists (select 1 from mt5_demo_orders where id = $1)
     on conflict (id) do nothing returning id`,
    [id, plan.side, plan.entry, plan.stopLoss, plan.takeProfit, plan.units, now],
  );
  if (inserted.length === 0) return false;
  const slot = await sql(
    `update mt5_demo_state set last_order_ms = $1 where id = 'default' and enabled and last_order_ms <= $2 returning id`,
    [now, now - DEMO_LIMITS.cooldownSec * 1000],
  );
  if (slot.length === 0) {
    await sql(`delete from mt5_demo_orders where id = $1 and status = 'queued'`, [id]);
    return false;
  }
  await sql(`delete from mt5_demo_orders where created_at_ms < $1`, [now - 30 * 86_400_000]);
  return true;
}

async function expireOld(now: number) {
  await sql(
    `update mt5_demo_orders set status = 'expired', reason = 'stale', updated_at_ms = $1
     where status = 'queued' and created_at_ms < $2`,
    [now, now - DEMO_LIMITS.maxSignalAgeSec * 1000],
  );
}

export async function demoStatus(now = Date.now()) {
  await expireOld(now);
  const r = await loadState();
  const orders = await sql<Row>(`select * from mt5_demo_orders order by created_at_ms desc limit 10`);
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
    orders: orders.map((o) => ({
      id: String(o.id),
      side: o.side,
      entry: Number(o.entry),
      stopLoss: Number(o.stop_loss),
      takeProfit: Number(o.take_profit),
      lots: o.lots != null ? Number(o.lots) : Number(o.units) / DEMO_LIMITS.unitsPerLot,
      fillPrice: o.fill_price != null ? Number(o.fill_price) : null,
      status: o.status,
      reason: o.reason ? (DEMO_REASONS[String(o.reason)] ?? null) : null,
      at: Number(o.created_at_ms),
    })),
  };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
const known = (map: Record<string, string>, v: unknown) =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(map, v) ? v : null;

/** Records the EA's report and answers in `key=value` lines. */
export async function syncDemo(body: Record<string, unknown>, now = Date.now()): Promise<string> {
  const mode = body.mode === "demo" || body.mode === "real" || body.mode === "contest" ? body.mode : "offline";
  const tag = mode !== "offline" && typeof body.account === "string" && /^[0-9a-f]{16,64}$/.test(body.account) ? body.account : null;
  const login = str(body.login, 32);
  let state = known(DEMO_EA_STATES, body.state) ?? "off";
  const positions = Math.round(num(body.positions, 0, 1000) ?? 0);

  const before = await loadState();
  const sameAccount = tag != null && tag === before.bound_account && mode === "demo";
  if (before.enabled && tag != null && !sameAccount) {
    // A different or non-demo account ends the run; the owner restarts it.
    await sql(`update mt5_demo_state set enabled = false, close_all = false where id = 'default'`);
    await cancelQueued(now);
    state = "other_account";
  } else if (!before.enabled && before.ea_state === "other_account" && tag === before.account_tag && state === "off") {
    state = "other_account";
  }

  const res = (body.result ?? null) as Record<string, unknown> | null;
  if (res && typeof res.id === "string" && /^[0-9a-f]{20}$/.test(res.id)) {
    const filled = res.ok === true;
    await sql(
      `update mt5_demo_orders set status = $2, reason = $3, lots = $4, fill_price = $5, updated_at_ms = $6
       where id = $1 and status = 'sent'`,
      [res.id, filled ? "filled" : "rejected", filled ? null : (known(DEMO_REASONS, res.reason) ?? "broker"),
        filled ? num(res.lots, 0, 100) : null, filled ? num(res.price, 0, 1000) : null, now],
    );
  }

  const [r] = await sql<Row>(
    `update mt5_demo_state set account_tag = $1, account_mode = $2, login_masked = $3, server = $4, ea_state = $5,
       positions = $6, day_pnl_jpy = $7, last_seen_ms = $8
     where id = 'default' returning enabled, close_all, bound_account`,
    [tag, mode, login ? maskMt5Login(login) : null, str(body.server, 80) || null, state, positions,
      num(body.dayPnl, -1e9, 1e9) ?? 0, now],
  );

  await expireOld(now);
  const bound = tag != null && mode === "demo" && tag === r.bound_account;
  const enabled = r.enabled === true && bound;
  const lines = [`enabled=${enabled ? 1 : 0}`, `close=${bound && r.close_all === true ? 1 : 0}`];

  if (enabled && state === "ready") {
    // Claimed once and never redelivered, so a lost reply cannot double an order.
    const [o] = await sql<Row>(
      `update mt5_demo_orders set status = 'sent', updated_at_ms = $1
       where status = 'queued' and id = (select id from mt5_demo_orders where status = 'queued' order by created_at_ms limit 1)
         and exists (select 1 from mt5_demo_state where id = 'default' and enabled)
       returning *`,
      [now],
    );
    if (o) {
      const ttl = Math.floor(DEMO_LIMITS.maxSignalAgeSec - (now - Number(o.created_at_ms)) / 1000);
      lines.push(
        `id=${o.id}`, `symbol=${DEMO_LIMITS.symbol}`, `side=${o.side}`, `entry=${Number(o.entry).toFixed(3)}`,
        `sl=${Number(o.stop_loss).toFixed(3)}`, `tp=${Number(o.take_profit).toFixed(3)}`, `units=${o.units}`, `ttl=${ttl}`,
      );
    }
  }
  return lines.join("\n") + "\nend=1\n";
}
