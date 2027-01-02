/** Smoke: demo-only MT5 auto trading. Usage: npx tsx scripts/smoke-mt5-demo.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUTO_TRADE_HARD_OFF, DEFAULT_LIVE_LOT_JPY } from "../src/lib/broker/config";
import { DEMO_LIMITS as L } from "../src/lib/broker/mt5-demo-config";
import { DEMO_EA_SOURCE } from "../src/lib/broker/mt5-demo-source";
import { clearMarketCaches, mockMarket, WEEKDAY, WEEKEND } from "./mock-market";
import { pricePnlJpy } from "../src/lib/paper/pnl";

async function main() {
  const market = mockMarket();
  const at = (ms: number, quoteTime: number | null = null) => { market.now = ms; market.quoteTime = quoteTime; clearMarketCaches(); };
  process.env.DESK_PASSWORD = "smoke-desk-password";
  const demo = await import("../src/lib/broker/mt5-demo");
  const { issueMt5BridgeToken, requireMt5BridgeToken } = await import("../src/lib/broker/mt5-token");
  const { DESK_SESSION_COOKIE, mintDeskSessionCookieValue } = await import("../src/lib/server/desk-session");
  const desk = await import("../src/app/api/desk/mt5-demo/route");
  const ea = (await import("../src/app/api/broker/mt5/demo/route")).POST;
  const cookie = `${DESK_SESSION_COOKIE}=${await mintDeskSessionCookieValue()}`;
  const req = (body?: unknown, headers: Record<string, string> = { cookie }) =>
    new Request("http://localhost/x", {
      method: body === undefined ? "GET" : "POST",
      headers: { "sec-fetch-site": "same-origin", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  // Sizing matches the app's PnL math, and the EA carries the same limits.
  assert.equal(AUTO_TRADE_HARD_OFF, true);
  assert.equal(L.units, DEFAULT_LIVE_LOT_JPY);
  assert.equal(Math.round(pricePnlJpy("long", 150, 151, 1)), L.units);
  assert.equal(readFileSync("mt5/MoneyGameDemo.mq5", "utf8"), DEMO_EA_SOURCE, "run node scripts/gen-mt5-demo.mjs");
  const def = (n: string) => Number(new RegExp(`#define ${n} ([\\d.]+)`).exec(DEMO_EA_SOURCE)![1]);
  assert.equal(def("LOTS"), L.lots);
  assert.equal(def("MAX_AGE_SEC"), L.maxSignalAgeSec);
  assert.equal(def("POLL_SEC"), L.pollSec);
  assert.equal(DEMO_EA_SOURCE.match(/OrderSend\w*\(/g)?.length, 1);
  assert.ok(!/^\s*(s?input)\s/m.test(DEMO_EA_SOURCE));

  const { prependServerNotice } = await import("../src/lib/push/server-notices");
  const { manageOpenPaper } = await import("../src/lib/paper/auto-entry");
  const now = Date.now();
  const sig = (id: string, o = {}) => ({ id, title: "t", side: "long" as const, labelJa: "買い" as const, reasons: [], signalIds: [],
    strength: 1, risk: 0.01, rewardR: 2, atr: null, method: "atr" as const,
    entryPrice: 150, stopLoss: 149.99, takeProfit: 150.02, at: now / 1000 - 30, ...o });

  // Auth and stable key.
  const origin = "https://enmyaku.apps.grok.bot";
  const bridge = await issueMt5BridgeToken();
  assert.equal((await desk.GET(req(undefined, {}))).status, 401);
  assert.equal((await desk.POST(req({ action: "start" }, { cookie, "sec-fetch-site": "cross-site" }))).status, 401);
  assert.equal((await ea(req({}, { "x-mt5-demo-key": bridge }))).status, 401);
  const download = async () => /DEMO_KEY "([0-9a-f]{64})"/.exec((await (await desk.POST(req({ action: "download", origin }))).json()).source)![1];
  const key = await download();
  assert.equal(await download(), key);
  assert.equal((await requireMt5BridgeToken(req(undefined, { "x-mt5-bridge-token": bridge }))).ok, true);
  assert.equal((await requireMt5BridgeToken(req(undefined, { "x-mt5-bridge-token": key }))).ok, false);
  assert.equal((await desk.GET(req(undefined, { "x-mt5-demo-key": key }))).status, 401);

  const acct = { mode: "demo", account: "a".repeat(32), login: "90...12", server: "OANDA-Japan MT5 Demo", state: "ready", positions: 0, dayPnl: 0 };
  const sync = async (o = {}) => (await ea(req({ ...acct, ...o }, { "x-mt5-demo-key": key }))).text();

  // Off by default; live accounts cannot start.
  assert.equal((await desk.POST(req({ action: "start" }))).status, 409);
  await sync({ mode: "real", state: "not_demo" });
  assert.equal((await desk.POST(req({ action: "start" }))).status, 409);
  assert.match(await sync(), /^enabled=0/);
  assert.equal(await demo.queueDemoSignal(sig("s0"), 60), false);
  assert.equal((await desk.POST(req({ action: "start" }))).status, 200);

  // Every notice is mirrored with exact levels, once.
  await prependServerNotice(sig("s1"));
  await prependServerNotice(sig("s1"));
  await prependServerNotice(sig("s2", { stopLoss: 148, takeProfit: 154 }));
  const out = await sync();
  const ids = [...out.matchAll(/order=([0-9a-f]{20}),USDJPY,buy,150.00000,([\d.]+),/g)];
  assert.equal(ids.length, 2);
  const id1 = ids.find((m) => m[2] === "149.99000")![1];
  const id2 = ids.find((m) => m[2] === "148.00000")![1];
  assert.doesNotMatch(await sync({ open: ["11", "12"], results: [
    { id: id1, ok: true, ticket: "11", price: 150.002 }, { id: id2, ok: true, ticket: "12", price: 150.003 }] }), /order=|exit=/);
  let st = await demo.demoStatus();
  assert.equal(st.orders.filter((o) => o.status === "filled").length, 2);
  assert.equal(st.loginMasked, "90…12");

  // App settlement closes the matching position.
  await manageOpenPaper(150.03);
  assert.match(await sync({ open: ["11", "12"] }), /exit=11\nend=1/);
  assert.doesNotMatch(await sync({ open: ["12"] }), /exit=/);
  st = await demo.demoStatus();
  assert.equal(st.orders.find((o) => o.id === id1)!.status, "closed");

  // Skips are recorded with a reason.
  await demo.queueDemoSignal(sig("s3"));
  const id3 = /order=([0-9a-f]{20})/.exec(await sync())![1];
  await sync({ results: [{ id: id3, ok: false, reason: "margin" }] });
  assert.match((await demo.demoStatus()).orders.find((o) => o.id === id3)!.reason!, /証拠金/);
  const t2 = now + 400_000;
  at(t2);
  assert.equal(await demo.queueDemoSignal(sig("s4"), t2), true);
  assert.doesNotMatch(await demo.syncDemo(acct, t2 + 200_000), /order=/);
  assert.equal((await demo.demoStatus(t2 + 200_000)).orders[0].status, "expired");

  // Closed market and stale quotes are skipped server-side.
  const t4 = now + 700_000;
  at(t4, t4 - 600_000);
  assert.equal(await demo.queueDemoSignal(sig("old-quote"), t4), false);
  assert.match((await demo.demoStatus(t4)).orders[0].reason!, /価格データ/);
  at(t4);
  assert.equal(await demo.queueDemoSignal(sig("late-quote"), t4), true);
  at(t4, t4 - 600_000);
  assert.doesNotMatch(await demo.syncDemo(acct, t4), /order=/);
  at(WEEKEND);
  assert.equal(await demo.queueDemoSignal(sig("weekend")), false);
  assert.match((await demo.demoStatus()).orders[0].reason!, /休場/);
  at(WEEKDAY);

  // Kill switch.
  assert.equal(await demo.queueDemoSignal(sig("s5")), true);
  await desk.POST(req({ action: "stop" }));
  const stopped = await sync({ positions: 1 });
  assert.match(stopped, /^enabled=0\nclose=1\nend=1/);
  st = await demo.demoStatus();
  assert.equal(st.closing, true);

  // Switching accounts ends the run.
  await desk.POST(req({ action: "start" }));
  assert.match(await sync({ account: "b".repeat(32) }), /^enabled=0\nclose=0/);
  assert.equal((await demo.demoStatus()).enabled, false);

  await desk.POST(req({ action: "revoke" }));
  assert.equal((await ea(req(acct, { "x-mt5-demo-key": key }))).status, 401);
  assert.notEqual(await download(), key);
  console.log("mt5 demo smoke ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
