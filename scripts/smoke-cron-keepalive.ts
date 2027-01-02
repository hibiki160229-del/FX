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
      for (const h of [{}, { authorization: `Bearer ${bearer}` }, { "x-enmyaku-admin-token": route === "cron/tick" ? "smoke-admin" : token }, { authorization: "Bearer smoke-admin" }, { "x-enmyaku-admin-token": "smoke-admin" }]) {
        const res = await mod[m](req(`/api/${route}`, m, m === "GET" ? undefined : {}, h as Record<string, string>), {
          params: Promise.resolve({ id: "x" }),
        });
        assert.ok(res.status === 401 || res.status === 403, `${m} ${route} -> ${res.status}`);
        checked++;
      }
    }
  }
  assert.equal((await tick.GET(req("/api/cron/tick"))).status, 401);
  for (const gone of ["analyze", "analysis/tick", "signals/tick"]) {
    assert.ok(!files.some((f) => path.dirname(f) === gone), gone);
  }
  assert.equal("DELETE" in (await import("../src/app/api/pnl/fixed/route")), false);

  // Sessions.
  const ok = await unlock(req("/api/desk/unlock", "POST", { password: "smoke-desk-password" }));
  assert.equal(ok.status, 200);
  const jar = ok.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  assert.equal((await requireDeskAccess(req("/", "GET", undefined, { cookie: jar }))).ok, true);
  assert.equal((await requireDeskAccess(req("/", "POST", {}, { cookie: jar, "sec-fetch-site": "cross-site" }))).ok, false);

  // Neither the admin token nor a platform identity opens the desk.
  assert.equal((await requireDeskAccess(req("/", "GET", undefined, { "x-enmyaku-admin-token": "smoke-admin" }))).ok, false);
  assert.equal((await requireDeskAccess(req("/", "GET", undefined, { authorization: "Bearer smoke-admin" }))).ok, false);
  delete process.env.CURSOR_APP_ID;
  assert.equal((await requireDeskAccess(req("/"))).ok, false);
  process.env.CURSOR_APP_ID = "smoke-app";

  // Lockout is per visitor.
  const tryFrom = (ip: string, password: string, extra: Record<string, string> = {}) =>
    unlock(req("/api/desk/unlock", "POST", { password }, { "x-real-ip": ip, ...extra }));
  const burst = await Promise.all(Array.from({ length: 20 }, () => tryFrom("203.0.113.5", "no")));
  assert.equal(burst.filter((r) => r.status === 401).length, s.UNLOCK_MAX_ATTEMPTS);
  assert.equal((await tryFrom("203.0.113.5", "smoke-desk-password")).status, 429);
  // The stored count survives a restart and is not written past the limit.
  (globalThis as { __enmyakuUnlockLocal?: Map<string, unknown> }).__enmyakuUnlockLocal?.clear();
  assert.equal((await tryFrom("203.0.113.5", "no")).status, 429);
  const [stored] = await sql<{ count: number }>(`select count from rate_counters where key like 'unlock:ip:%'`);
  assert.equal(Number(stored.count), s.UNLOCK_MAX_ATTEMPTS);
  assert.equal((await tryFrom("198.51.100.7", "smoke-desk-password")).status, 200);
  const device = jar.split("; ").find((c) => c.startsWith(s.DESK_DEVICE_COOKIE))!;
  assert.equal((await tryFrom("203.0.113.5", "smoke-desk-password", { cookie: device })).status, 200);
  const { visitorAddress } = await import("../src/lib/server/visitor");
  const v6 = (ip: string) => visitorAddress(req("/", "GET", undefined, { "x-real-ip": ip }));
  assert.equal(v6("2001:db8:1:2::1"), v6("2001:db8:1:2:aaaa::9"));
  assert.equal(v6("not-an-ip"), "unknown");
  // Many addresses: further attempts from new browsers cost proof of work.
  const { sha256Ascii, solveUnlockChallenge } = await import("../src/lib/unlock-proof");
  const { createHash } = await import("node:crypto");
  for (const len of [0, 3, 55, 56, 64, 110]) {
    const text = "a".repeat(len);
    assert.equal(Buffer.from(sha256Ascii(text)).toString("hex"), createHash("sha256").update(text).digest("hex"));
  }
  for (let i = 0; i < s.UNLOCK_SHARED_BUDGET; i++) await tryFrom(`10.1.0.${i}`, "no");
  const asked = await tryFrom("198.51.100.20", "smoke-desk-password");
  assert.equal(asked.status, 428);
  const withProof = (ip: string, password: string, proof: unknown) =>
    unlock(req("/api/desk/unlock", "POST", { password, proof }, { "x-real-ip": ip }));
  const solved = await solveUnlockChallenge(await asked.json());
  assert.equal((await withProof("198.51.100.21", "no", solved)).status, 428);
  assert.equal((await withProof("198.51.100.20", "no", solved)).status, 401);
  assert.equal((await withProof("198.51.100.20", "no", solved)).status, 428);
  const again = await solveUnlockChallenge(await (await tryFrom("198.51.100.20", "x")).json());
  assert.equal((await withProof("198.51.100.20", "smoke-desk-password", again)).status, 200);
  assert.equal((await tryFrom("198.51.100.22", "smoke-desk-password", { cookie: device })).status, 200);

  await sql(`delete from rate_counters where key like 'unlock:%'`);
  // A full table neither grows nor locks out a new visitor.
  await sql(`insert into rate_counters select 'unlock:ip:f' || g, $1, 1 from generate_series(1, $2::int) g`, [Date.now(), s.UNLOCK_MAX_TRACKED]);
  assert.equal((await tryFrom("192.0.2.9", "no")).status, 401);
  const [n] = await sql<{ n: number }>(`select count(*)::int as n from rate_counters where key like 'unlock:ip:%'`);
  assert.equal(Number(n.n), s.UNLOCK_MAX_TRACKED);
  assert.equal((await tryFrom("192.0.2.10", "smoke-desk-password")).status, 200);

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

  process.env.DESK_PASSWORD = "smoke-desk-password";
  const ownerCookie = cookieOf(await s.mintDeskSessionCookieValue());

  // Cron lease.
  const result = { fired: 0, fixedUpserted: 0, mark: 150, intervals: ["1m"] } as never;
  let calls = 0;
  const deps = {
    full: async () => { calls++; await new Promise((r) => setTimeout(r, 50)); return result; },
    analysis: async () => {},
    deadlineMs: 1000,
  };
  const both = await Promise.all([cron.runCronTick("primary", deps), cron.runCronTick("primary", deps)]);
  assert.equal(calls, 1);
  assert.deepEqual(both.map((o) => o.body.mode ?? o.body.skipped).sort(), ["full", "running"]);
  assert.equal((await cron.runCronTick("primary", deps)).body.skipped, "recent");
  await sql(`update cron_tick_state set last_ok_ms = $1`, [Date.now() - 60_000]);
  assert.equal((await cron.runCronTick("backup", deps)).body.skipped, "recent");
  assert.equal((await cron.runCronTick("primary", deps)).body.mode, "full");
  await sql(`update cron_tick_state set last_ok_ms = 0`);
  const deferred = await cron.runCronTick("primary", { ...deps, full: async () => ({ mark: 150, intervals: ["1m"], settleDeferred: true }) as never });
  assert.equal(deferred.body.error, "settlement_deferred");
  await sql(`update cron_tick_state set last_ok_ms = 0`);
  assert.equal((await cron.runCronTick("backup", { ...deps, full: async () => { throw new Error("x"); } })).status, 503);
  assert.equal((await cron.runCronTick("backup", { ...deps, full: async () => ({ mark: null }) as never })).status, 503);
  const slow = await cron.runCronTick("primary", { ...deps, deadlineMs: 10, full: () => new Promise((r) => setTimeout(() => r(result), 80)) });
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
  // A failed fetch after a gap must not settle at the current price.
  const held = await manageOpenPaper(148, "yahoo");
  assert.equal(held.settleDeferred, true);
  assert.equal((await listFixedPnlSnapshots()).length, 0);
  assert.equal((await loadFloatingPnlState())?.barsCheckedAt, t0);
  (globalThis as { __enmyakuOhlcvCache?: Map<string, unknown> }).__enmyakuOhlcvCache?.clear();
  feedUp = true;
  const managed = await manageOpenPaper(150, "yahoo");
  assert.equal(managed.fixedUpserted, 1);
  const [fixed] = await listFixedPnlSnapshots();
  assert.equal(fixed.zone, "tp");
  assert.equal(fixed.pnl, 30_000);
  assert.equal(fixed.updatedAt, t0 + 20 * 60_000);

  // A short outage still settles at the live mark.
  const notice = (id: string, receivedAt: number) => ({ id, side: "long" as const, labelJa: "買い" as const, title: "t", entryPrice: 150, takeProfit: 151, stopLoss: 149, rewardR: 1, strength: 1, reasons: [], at: receivedAt, receivedAt });
  const clear = () => (globalThis as { __enmyakuOhlcvCache?: Map<string, unknown> }).__enmyakuOhlcvCache?.clear();
  await upsertServerNotices([notice("n2", Date.now() - 50_000)]);
  await saveFloatingPnlState({ mark: 150, updatedAt: Date.now(), barsCheckedAt: Date.now() - 30_000, signals: [], positions: [] });
  clear(); feedUp = false;
  assert.equal((await manageOpenPaper(151.5, "yahoo")).fixedUpserted, 1);

  // Browser-computed rows are ignored; the server replay decides.
  await upsertServerNotices([notice("n3", t0)]);
  await saveFloatingPnlState({ mark: 150, updatedAt: t0, barsCheckedAt: t0, signals: [], positions: [] });
  clear();
  const feed = globalThis.fetch;
  feedUp = true;
  globalThis.fetch = (async (u: string) =>
    String(u).includes("range=5m")
      ? Response.json({ chart: { result: [{ meta: { regularMarketPrice: 148.5, regularMarketTime: Math.floor(Date.now() / 1000) } }] } })
      : feed(u)) as typeof fetch;
  const fixedRoute = await import("../src/app/api/pnl/fixed/route");
  const posted = await fixedRoute.POST(req("/api/pnl/fixed", "POST", { items: [
    { key: "sig:n3", title: "t", when: t0, zone: "sl", pnl: -30000, kind: "signal", side: "long", valuedAt: 149, updatedAt: Date.now() },
    { key: "sig:ghost", title: "t", when: t0, zone: "tp", pnl: 1, kind: "signal", side: "long", valuedAt: 151, updatedAt: Date.now() },
  ] }, { cookie: ownerCookie }));
  assert.equal(posted.status, 200);
  const rows = await listFixedPnlSnapshots();
  assert.equal(rows.find((r) => r.key === "sig:n3")?.zone, "tp");
  assert.equal(rows.find((r) => r.key === "sig:n3")?.updatedAt, t0 + 20 * 60_000);
  assert.equal(rows.some((r) => r.key === "sig:ghost"), false);

  // Collapsed levels are rejected.
  const { hasDistinctLevels, evaluateClosedBarFire, evaluateDeskEntryFire } = await import("../src/lib/alerts");
  assert.equal(hasDistinctLevels({ side: "short", entryPrice: 162.55, takeProfit: 162.55, stopLoss: 162.55 }), false);
  assert.equal(hasDistinctLevels({ side: "long", entryPrice: 150, takeProfit: 151, stopLoss: 149 }), true);
  const noticeRoute = await import("../src/app/api/signals/notice/route");
  const flat = { ...notice("flat", Date.now()), takeProfit: 150, stopLoss: 150, risk: 0 };
  const rejected = await noticeRoute.POST(req("/api/signals/notice", "POST", { alert: flat }, { cookie: ownerCookie }));
  assert.equal(rejected.status, 400);

  // At the start of a minute, the just-closed bar is still evaluated.
  const { generateMockOhlcv } = await import("../src/lib/data/mock-ohlcv");
  const start = Math.floor(Date.now() / 60_000) * 60 - 600 * 60;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let px = generateMockOhlcv(1)[0].close;
  const series = Array.from({ length: 600 }, (_, i) => {
    const open = px;
    px = open + (rnd() - 0.5) * 0.08 + Math.sin(i / 25) * 0.01;
    return { time: start + i * 60, open, close: px, high: Math.max(open, px) + rnd() * 0.02, low: Math.min(open, px) - rnd() * 0.02, volume: 0 };
  });
  let rescued = 0;
  for (let n = 200; n < 600; n++) {
    const closedBars = series.slice(0, n);
    const mid = closedBars[n - 1].close;
    const now = (start + n * 60) * 1000 + 2000;
    const quote = { pair: "USD/JPY" as const, bid: mid, ask: mid, mid, time: now, source: "yahoo" as const, mode: "poll" as const };
    const closed = evaluateClosedBarFire({ bars: closedBars, quote, interval: "1m", now });
    if (!closed.alerts.length) continue;
    assert.equal(closed.alerts[0].at, closedBars[n - 1].time);
    assert.equal(evaluateClosedBarFire({ bars: closedBars, quote, interval: "1m", now: now + 600_000 }).alerts.length, 0);
    if (!evaluateDeskEntryFire({ bars: closedBars, quote, interval: "1m" }).alerts.length) rescued++;
  }
  assert.ok(rescued > 0, "closed-bar evaluation found no extra signals");

  // The combined cron scan covers every timeframe.
  const { tickSignalWatch } = await import("../src/lib/push/signal-watcher");
  clear();
  globalThis.fetch = (async (u: string) =>
    String(u).includes("range=5m")
      ? Response.json({ chart: { result: [{ meta: { regularMarketPrice: px, regularMarketTime: Math.floor(Date.now() / 1000) } }] } })
      : Response.json({ chart: { result: [{ timestamp: series.map((x) => x.time), indicators: { quote: [{ open: series.map((x) => x.open), high: series.map((x) => x.high), low: series.map((x) => x.low), close: series.map((x) => x.close) }] } }] } })) as typeof fetch;
  const scan = await tickSignalWatch();
  assert.equal(scan.intervals.length, 5);
  assert.equal(scan.settleDeferred, false);

  console.log(`smoke-cron-keepalive: ok (${checked} refused requests)`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
