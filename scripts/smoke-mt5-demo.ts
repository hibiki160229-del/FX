/** Smoke: demo-only MT5 auto trading. Usage: npx tsx scripts/smoke-mt5-demo.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUTO_TRADE_HARD_OFF, DEFAULT_LIVE_BUDGET_JPY, DEFAULT_LIVE_LOT_JPY } from "../src/lib/broker/config";
import { DEMO_LIMITS as L, demoUnits, planDemoOrder } from "../src/lib/broker/mt5-demo-config";
import { DEMO_EA_SOURCE } from "../src/lib/broker/mt5-demo-source";
import { pricePnlJpy } from "../src/lib/paper/pnl";

async function main() {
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
  assert.equal(L.maxUnits, DEFAULT_LIVE_LOT_JPY);
  assert.equal(L.budgetJpy, DEFAULT_LIVE_BUDGET_JPY);
  assert.equal(Math.round(pricePnlJpy("long", 150, 151, 1)), L.maxUnits);
  assert.equal(demoUnits(150, 0.05), 30000);
  assert.equal(demoUnits(150, 0.2), 15000);
  assert.equal(demoUnits(200, 0.05), 25000);
  assert.equal(readFileSync("mt5/MoneyGameDemo.mq5", "utf8"), DEMO_EA_SOURCE, "run node scripts/gen-mt5-demo.mjs");
  const def = (n: string) => Number(new RegExp(`#define ${n} ([\\d.]+)`).exec(DEMO_EA_SOURCE)![1]);
  assert.equal(def("MAX_UNITS"), L.maxUnits);
  assert.equal(def("BUDGET_JPY"), L.budgetJpy);
  assert.equal(def("RISK_JPY"), L.riskPerTradeJpy);
  assert.equal(def("DAILY_LOSS_JPY"), L.dailyLossJpy);
  assert.equal(def("MAX_LEVERAGE"), L.maxLeverage);
  assert.equal(def("MAX_POSITIONS"), L.maxPositions);
  assert.equal(def("MAX_TRADES_DAY"), L.maxTradesPerDay);
  assert.equal(def("COOLDOWN_SEC"), L.cooldownSec);
  assert.equal(def("MAX_AGE_SEC"), L.maxSignalAgeSec);
  assert.equal(def("MAX_DRIFT_PIPS"), L.maxDriftPips);
  assert.equal(def("MAX_SPREAD_PIPS"), L.maxSpreadPips);
  assert.equal(DEMO_EA_SOURCE.match(/OrderSend\w*\(/g)?.length, 1);
  assert.ok(!/^\s*(s?input)\s/m.test(DEMO_EA_SOURCE));

  const now = Date.now();
  const sig = (id: string, o = {}) => ({ id, side: "long" as const, entryPrice: 150, stopLoss: 149.95, takeProfit: 150.1, at: now / 1000 - 30, ...o });
  assert.equal(planDemoOrder(sig("a", { at: now / 1000 - 600 }), 60, now), null);
  assert.equal(planDemoOrder(sig("a", { stopLoss: 150.1 }), 60, now), null);
  assert.equal(planDemoOrder(sig("a", { stopLoss: 148 }), 60, now), null);
  assert.deepEqual(planDemoOrder(sig("a", { stopLoss: 149.99, takeProfit: 150.02 }), 60, now),
    { side: "buy", entry: 150, stopLoss: 149.97, takeProfit: 150.06, units: 30000 });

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

  // One delivery only, dedupe and cooldown.
  assert.equal(await demo.queueDemoSignal(sig("s1"), 60), true);
  assert.equal(await demo.queueDemoSignal(sig("s1"), 60), false);
  assert.equal(await demo.queueDemoSignal(sig("s2"), 60), false);
  const out = await sync();
  const id = /id=([0-9a-f]{20})/.exec(out)![1];
  assert.match(out, /symbol=USDJPY\nside=buy\nentry=150.000\nsl=149.950\ntp=150.100\nunits=30000/);
  assert.doesNotMatch(await sync({ result: { id, ok: true, lots: 0.3, price: 150.002 } }), /id=/);
  let st = await demo.demoStatus();
  assert.equal(st.orders[0].status, "filled");
  assert.equal(st.loginMasked, "90…12");

  // Stale signals expire.
  const t2 = now + 400_000;
  await demo.syncDemo(acct, t2);
  assert.equal(await demo.queueDemoSignal(sig("s1", { at: t2 / 1000 }), 60, t2), false);
  assert.equal(await demo.queueDemoSignal(sig("s3", { at: t2 / 1000 }), 60, t2), true);
  assert.doesNotMatch(await demo.syncDemo(acct, t2 + 100_000), /id=/);

  // Kill switch.
  const t3 = now + 800_000;
  await demo.syncDemo(acct, t3);
  assert.equal(await demo.queueDemoSignal(sig("s4", { at: t3 / 1000 }), 60, t3), true);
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
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
