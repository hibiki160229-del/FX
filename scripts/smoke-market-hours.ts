/** Smoke: market-hours and freshness guards. Usage: npx tsx scripts/smoke-market-hours.ts */
import assert from "node:assert/strict";
import { evaluateDeskEntryFire } from "../src/lib/alerts";
import { canFireSignals, cleanBars, isBarFresh, isFxMarketOpen, marketState, signalInterval } from "../src/lib/realtime/market-hours";
import { evaluateSignals } from "../src/lib/signals";
import { clearMarketCaches, mockMarket, WEEKDAY, WEEKEND, type MockBar } from "./mock-market";

const bar = (time: number, p: number, r = 0) => ({ time, open: p, high: p + r, low: p - r, close: p, volume: 0 });

function walk(endSec: number, step: number, n: number) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let px = 150;
  return Array.from({ length: n }, (_, i) => {
    const open = px;
    px = open + (rnd() - 0.5) * 0.08 + Math.sin(i / 25) * 0.01;
    return { time: endSec - (n - 1 - i) * step, open, close: px, high: Math.max(open, px) + rnd() * 0.02, low: Math.min(open, px) - rnd() * 0.02, volume: 0 };
  });
}

async function main() {
  process.env.DESK_PASSWORD = "smoke-desk-password";
  delete process.env.TWELVE_DATA_API_KEY;
  const t = Date.parse;
  assert.ok(isFxMarketOpen(WEEKDAY));
  assert.ok(!isFxMarketOpen(WEEKEND));
  assert.ok(isFxMarketOpen(t("2026-12-18T21:59:00Z")) && !isFxMarketOpen(t("2026-12-18T22:00:00Z")));
  assert.ok(!isFxMarketOpen(t("2026-12-20T21:59:00Z")) && isFxMarketOpen(t("2026-12-20T22:00:00Z")));
  assert.ok(isFxMarketOpen(t("2026-07-12T21:00:00Z")) && !isFxMarketOpen(t("2026-07-10T21:00:00Z")));
  assert.ok(!isFxMarketOpen(t("2027-01-01T10:00:00Z")) && isFxMarketOpen(t("2027-01-04T00:00:00Z")));
  assert.equal(marketState({ time: WEEKDAY - 240_000 }, WEEKDAY), "open");
  assert.equal(marketState({ time: WEEKDAY - 360_000 }, WEEKDAY), "stale");
  assert.equal(marketState(null, WEEKDAY), "stale");
  assert.equal(signalInterval(["short:1:bb-upper@15m"], "1m"), "15m");
  assert.ok(isBarFresh(WEEKDAY / 1000 - 3000, "1h", WEEKDAY));
  assert.ok(!isBarFresh(WEEKDAY / 1000 - 3600, "1m", WEEKDAY));

  // Cleaning.
  const s0 = Math.floor(WEEKDAY / 60_000) * 60;
  assert.equal(cleanBars([bar(s0, 162.5500030517578, 0.01)], "1m")[0].close, 162.55);
  const quiet = [bar(s0, 150, 0.01), ...Array.from({ length: 8 }, (_, i) => bar(s0 + 60 * (i + 1), 150)), bar(s0 + 600, 150.1, 0.01)];
  assert.equal(cleanBars(quiet, "1m").length, quiet.length);
  const filler = [bar(s0, 150, 0.01), ...Array.from({ length: 60 }, (_, i) => bar(s0 + 900 * (i + 1), 150.2)), bar(s0 + 900 * 61, 150.3, 0.01)];
  assert.equal(cleanBars(filler, "15m").length, 2);
  assert.equal(cleanBars([bar(t("2027-01-01T03:00:00Z") / 1000, 162.864)], "15m").length, 0);
  assert.equal(cleanBars([bar(t("2027-01-01T00:00:00Z") / 1000, 162.864)], "1d").length, 1);
  const frozen = Array.from({ length: 100 }, (_, i) => bar(s0 + i * 900, 162.55));
  assert.equal(evaluateSignals(frozen, undefined, { interval: "15m" }).filter((h) => h.id.startsWith("bb")).length, 0);

  // Find a 1m window that fires.
  const all = walk(s0, 60, 900);
  let cut = 0;
  for (let n = 400; n < 900 && !cut; n++) {
    const w = all.slice(n - 400, n);
    const q = { pair: "USD/JPY" as const, bid: 0, ask: 0, mid: w[399].close, time: w[399].time * 1000, source: "yahoo" as const, mode: "poll" as const };
    clearMarketCaches();
    if (evaluateDeskEntryFire({ bars: w, quote: q, interval: "1m" }).alerts.length) cut = n;
  }
  assert.ok(cut, "no firing window");
  const m = mockMarket();
  const load = (now: number, lagSec = 0) => {
    m.now = now;
    const shift = (step: number): MockBar[] => {
      const end = Math.floor((now / 1000 - lagSec) / step) * step;
      return all.slice(cut - 400, cut).map((b, i) => ({ ...b, time: end - (399 - i) * step }));
    };
    m.bars = { "1m": shift(60), "5m": shift(300), "15m": shift(900), "30m": shift(1800), "1h": shift(3600) };
    m.price = all[cut - 1].close;
    clearMarketCaches();
  };

  const { tickFloatingPnl, tickSignalWatch } = await import("../src/lib/push/signal-watcher");
  const { sql } = await import("../src/lib/db");
  const { DESK_SESSION_COOKIE, mintDeskSessionCookieValue } = await import("../src/lib/server/desk-session");
  const notice = (await import("../src/app/api/signals/notice/route")).POST;
  const multi = (await import("../src/app/api/signals/multi/route")).GET;
  const reset = async () => {
    await sql(`delete from server_notices`);
    await sql(`delete from floating_pnl_state`);
  };
  const req = async (body?: unknown) =>
    new Request("http://localhost/x", {
      method: body ? "POST" : "GET",
      headers: { "sec-fetch-site": "same-origin", cookie: `${DESK_SESSION_COOKIE}=${await mintDeskSessionCookieValue()}` },
      body: body ? JSON.stringify(body) : undefined,
    });
  const post = async (id: string, at: number) =>
    (await notice(await req({ alert: { id, side: "long", labelJa: "買い", title: "t", reasons: [], signalIds: ["x@1m"], strength: 1,
      entryPrice: 150, stopLoss: 149.9, takeProfit: 150.2, risk: 0.1, rewardR: 2, at } }))).json();

  // Blocked: weekend, stale quote, stale bars.
  for (const [name, setup] of [
    ["weekend", () => load(WEEKEND)],
    ["stale quote", () => { load(WEEKDAY); m.quoteTime = WEEKDAY - 600_000; }],
    ["stale bars", () => load(WEEKDAY, 6 * 3600)],
  ] as const) {
    setup();
    await reset();
    assert.equal((await tickFloatingPnl()).fired, 0, name);
    const scan = await tickSignalWatch();
    assert.equal(scan.fired, 0, name);
    assert.equal(scan.intervals.length, 5, "cron still sees data");
    assert.deepEqual((await (await multi(await req())).json()).alerts, [], name);
    const at = name === "stale bars" ? m.now / 1000 - 6 * 3600 : m.now / 1000;
    assert.equal((await post(name, at)).added, false, name);
    m.quoteTime = null;
  }

  // Weekday: every path still fires.
  load(WEEKDAY);
  await reset();
  assert.ok(canFireSignals({ time: m.now }, m.bars["1m"].map((b) => ({ ...b, volume: 0 })), "1m"));
  assert.ok((await (await multi(await req())).json()).alerts.length > 0);
  assert.equal((await tickFloatingPnl()).fired, 1);
  await reset();
  load(WEEKDAY);
  assert.ok((await tickSignalWatch()).fired > 0);
  assert.equal((await post("ok", m.now / 1000 - 20)).added, true);
  console.log("market hours smoke ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
