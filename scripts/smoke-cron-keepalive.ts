/**
 * Smoke: lockout, session revocation, tick-only token, cron lease and
 * bar-based settlement. Usage: npx tsx scripts/smoke-cron-keepalive.ts
 */
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";

process.env.CURSOR_APP_ID = "smoke-app";
process.env.DESK_PASSWORD = "smoke-desk-password";
process.env.ENMYAKU_KEEPALIVE_TOKEN = "smoke-admin";
delete process.env.TWELVE_DATA_API_KEY;

const H = { "sec-fetch-site": "same-origin", "content-type": "application/json" };
const req = (url: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { ...H, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function main() {
  const { sql } = await import("../src/lib/db");
  const s = await import("../src/lib/server/desk-session");
  const { requireDeskAccess } = await import("../src/lib/server/auth");
  const cron = await import("../src/lib/server/cron-tick");
  const { firstBarHit } = await import("../src/lib/pnl/bar-settle");
  const unlock = (await import("../src/app/api/desk/unlock/route")).POST;
  const logout = (await import("../src/app/api/desk/logout/route")).POST;
  const tick = await import("../src/app/api/cron/tick/route");
  const cookieOf = (v: string) => `${s.DESK_SESSION_COOKIE}=${v}`;

  // Every route refuses strangers and the tick-only token.
  const token = await cron.getCronToken();
  const open = new Set(["desk/session", "desk/unlock", "desk/logout"]);
  const root = "src/app/api";
  const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith("route.ts"));
  let checked = 0;
  for (const f of files) {
    const route = path.dirname(f);
    if (open.has(route)) continue;
    const mod = await import(path.resolve(root, f));
    for (const m of ["GET", "POST", "PUT", "DELETE", "PATCH"]) {
      if (!mod[m]) continue;
      const bearer = route === "cron/tick" ? "smoke-admin" : token;
      for (const h of [{}, { authorization: `Bearer ${bearer}` }, { "x-enmyaku-admin-token": route === "cron/tick" ? "smoke-admin" : token }]) {
        const res = await mod[m](req(`/api/${route}`, m, m === "GET" ? undefined : {}, h as Record<string, string>), {
          params: Promise.resolve({ id: "x" }),
        });
        assert.ok(res.status === 401 || res.status === 403, `${m} ${route} -> ${res.status}`);
        checked++;
      }
    }
  }
  assert.equal((await tick.GET(req("/api/cron/tick"))).status, 401);

  // Sessions.
  const ok = await unlock(req("/api/desk/unlock", "POST", { password: "smoke-desk-password" }));
  assert.equal(ok.status, 200);
  const jar = ok.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  assert.equal((await requireDeskAccess(req("/", "GET", undefined, { cookie: jar }))).ok, true);
  assert.equal((await requireDeskAccess(req("/", "POST", {}, { cookie: jar, "sec-fetch-site": "cross-site" }))).ok, false);

  // Lockout, even with changing client headers.
  for (let i = 0; i < s.UNLOCK_MAX_ATTEMPTS; i++) {
    const r = await unlock(req("/api/desk/unlock", "POST", { password: "no" }, { "x-forwarded-for": `10.0.0.${i}` }));
    assert.equal(r.status, 401);
  }
  assert.equal((await unlock(req("/api/desk/unlock", "POST", { password: "smoke-desk-password" }))).status, 429);
  const device = jar.split("; ").find((c) => c.startsWith(s.DESK_DEVICE_COOKIE))!;
  assert.equal((await unlock(req("/api/desk/unlock", "POST", { password: "smoke-desk-password" }, { cookie: device }))).status, 200);

  await logout(req("/api/desk/logout", "POST", {}, { cookie: jar }));
  assert.equal(await s.deskSessionCookieValid(jar), false);
  const a = cookieOf(await s.mintDeskSessionCookieValue());
  const b = cookieOf(await s.mintDeskSessionCookieValue());
  await logout(req("/api/desk/logout", "POST", { all: true }, { cookie: a }));
  assert.equal(await s.deskSessionCookieValid(b), false);
  const c = cookieOf(await s.mintDeskSessionCookieValue());
  process.env.DESK_PASSWORD = "changed";
  assert.equal(await s.deskSessionCookieValid(c), false);
  delete process.env.DESK_PASSWORD;
  process.env.ADMIN_PASSWORD = "x";
  assert.equal(await s.deskSessionCookieValid(c), false);
  assert.equal((await unlock(req("/api/desk/unlock", "POST", { password: "x" }))).status, 503);

  // Cron lease.
  const result = { fired: 0, fixedUpserted: 0, mark: 150, intervals: ["1m"] } as never;
  let calls = 0;
  const deps = {
    full: async () => { calls++; await new Promise((r) => setTimeout(r, 50)); return result; },
    light: async () => { calls++; return result; },
    analysis: async () => {},
    deadlineMs: 1000,
  };
  const both = await Promise.all([cron.runCronTick("primary", deps), cron.runCronTick("primary", deps)]);
  assert.equal(calls, 1);
  assert.deepEqual(both.map((o) => o.body.mode ?? o.body.skipped).sort(), ["full", "running"]);
  assert.equal((await cron.runCronTick("primary", deps)).body.skipped, "recent");
  await sql(`update cron_tick_state set last_ok_ms = $1`, [Date.now() - 60_000]);
  assert.equal((await cron.runCronTick("backup", deps)).body.skipped, "recent");
  assert.equal((await cron.runCronTick("primary", deps)).body.mode, "light");
  await sql(`update cron_tick_state set last_ok_ms = 0`);
  assert.equal((await cron.runCronTick("backup", { ...deps, light: async () => { throw new Error("x"); } })).status, 503);
  assert.equal((await cron.runCronTick("backup", { ...deps, light: async () => ({ mark: null }) as never })).status, 503);
  const slow = await cron.runCronTick("primary", { ...deps, deadlineMs: 10, light: () => new Promise((r) => setTimeout(() => r(result), 80)) });
  assert.equal(slow.status, 504);
  await slow.background;
  await cron.rotateCronToken();
  assert.equal(await cron.cronTokenValid(req("/", "GET", undefined, { authorization: `Bearer ${token}` })), false);

  // Bar settlement.
  const t0 = Math.floor(Date.now() / 60_000) * 60_000 - 3_600_000;
  const bar = (i: number, high: number, low: number) => ({ time: t0 / 1000 + i * 60, open: 150, close: 150, high, low, volume: 0, spanMs: 60_000 });
  const base = { side: "long" as const, takeProfit: 151, stopLoss: 149, enteredAt: t0 + 10_000, since: t0, now: t0 + 3_600_000 };
  assert.equal(firstBarHit({ ...base, bars: [bar(0, 152, 148)] }), null);
  assert.deepEqual(firstBarHit({ ...base, bars: [bar(1, 151.5, 150), bar(2, 150, 148)] }), { zone: "tp", price: 151, at: t0 + 60_000 });
  assert.equal(firstBarHit({ ...base, bars: [bar(1, 152, 148)] })?.zone, "sl");
  assert.equal(firstBarHit({ ...base, side: "short", takeProfit: 149, stopLoss: 151, bars: [bar(1, 152, 148)] })?.zone, "sl");
  assert.equal(firstBarHit({ ...base, since: t0 + 600_000, bars: [bar(1, 152, 150)] }), null);

  // End to end through manageOpenPaper with a mocked feed.
  const { upsertServerNotices } = await import("../src/lib/push/server-notices");
  const { saveFloatingPnlState, loadFloatingPnlState } = await import("../src/lib/push/floating-pnl-store");
  const { listFixedPnlSnapshots } = await import("../src/lib/push/fixed-pnl-store");
  const { manageOpenPaper } = await import("../src/lib/paper/auto-entry");
  await upsertServerNotices([{ id: "n1", side: "long", labelJa: "買い", title: "t", entryPrice: 150, takeProfit: 151, stopLoss: 149, rewardR: 1, strength: 1, reasons: [], at: t0, receivedAt: t0 }]);
  await saveFloatingPnlState({ mark: 150, updatedAt: t0, barsCheckedAt: t0, signals: [], positions: [] });
  const bars = Array.from({ length: 50 }, (_, i) => bar(i, i === 20 ? 151.2 : 150.1, 149.9));
  let feedUp = false;
  globalThis.fetch = (async () =>
    feedUp
      ? Response.json({ chart: { result: [{ timestamp: bars.map((x) => x.time), indicators: { quote: [{ open: bars.map((x) => x.open), high: bars.map((x) => x.high), low: bars.map((x) => x.low), close: bars.map((x) => x.close) }] } }] } })
      : new Response("", { status: 500 })) as typeof fetch;
  await manageOpenPaper(150, "yahoo");
  assert.equal((await loadFloatingPnlState())?.barsCheckedAt, t0);
  (globalThis as { __enmyakuOhlcvCache?: Map<string, unknown> }).__enmyakuOhlcvCache?.clear();
  feedUp = true;
  const managed = await manageOpenPaper(150, "yahoo");
  assert.equal(managed.fixedUpserted, 1);
  const [fixed] = await listFixedPnlSnapshots();
  assert.equal(fixed.zone, "tp");
  assert.equal(fixed.pnl, 30_000);
  assert.equal(fixed.updatedAt, t0 + 20 * 60_000);

  console.log(`smoke-cron-keepalive: ok (${checked} refused requests)`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
