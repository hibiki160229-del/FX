/**
 * Smoke: MT5 bridge hard-off, intent queue, heartbeat, token auth helpers.
 * Usage: npx tsx scripts/smoke-mt5-bridge.ts
 */
import assert from "node:assert/strict";
import {
  AUTO_TRADE_HARD_OFF,
  canPlaceLiveOrders,
  claimQueuedIntents,
  countIntentsByStatus,
  enqueuePlaceMarketIntent,
  executionBackend,
  isAutoTradeEnabled,
  isMt5BridgeHeartbeatFresh,
  isMt5BridgeTokenConfigured,
  loadMt5BridgeState,
  placeLiveMarketOrder,
  recordMt5Heartbeat,
  requireMt5BridgeToken,
} from "../src/lib/broker";

async function main() {
  assert.equal(AUTO_TRADE_HARD_OFF, true);
  assert.equal(isAutoTradeEnabled(), false);
  assert.equal(canPlaceLiveOrders(), false);
  assert.equal(executionBackend(), "mt5_bridge");

  const refuse = await placeLiveMarketOrder({
    instrument: "USD_JPY",
    units: 1,
    side: "buy",
    mode: "live",
  });
  assert.equal(refuse.ok, false);
  if (!refuse.ok) {
    assert.equal(refuse.refused, true);
    assert.equal(refuse.code, "auto_trade_hard_off");
  }

  // Direct enqueue (simulates post-hard-off path) + claim + counts.
  const intent = await enqueuePlaceMarketIntent({
    side: "buy",
    symbol: "USDJPY",
    volume: 0.01,
    takeProfit: 160,
    stopLoss: 140,
  });
  assert.equal(intent.status, "queued");
  assert.equal(intent.symbol, "USDJPY");

  const claimed = await claimQueuedIntents(5);
  assert.ok(claimed.some((i) => i.id === intent.id));
  const counts = await countIntentsByStatus();
  assert.ok(counts.claimed >= 1);

  const before = await loadMt5BridgeState();
  assert.equal(isMt5BridgeHeartbeatFresh(before), false);

  const after = await recordMt5Heartbeat({
    bridgeVersion: "smoke",
    mt5LoginMasked: "12…89",
    mt5Server: "OANDA-Japan-TY3",
    connected: true,
    noteJa: "smoke",
  });
  assert.equal(after.connected, true);
  assert.ok(after.lastHeartbeatMs);
  assert.equal(isMt5BridgeHeartbeatFresh(after), true);

  // Token issued in the desk.
  process.env.DESK_PASSWORD = "smoke-desk-password";
  const { DESK_SESSION_COOKIE, mintDeskSessionCookieValue } = await import("../src/lib/server/desk-session");
  const { getCronToken } = await import("../src/lib/server/cron-tick");
  const desk = await import("../src/app/api/desk/mt5/route");
  const hb = (await import("../src/app/api/broker/mt5/heartbeat/route")).POST;
  const poll = (await import("../src/app/api/broker/mt5/intents/route")).GET;
  const ack = (await import("../src/app/api/broker/mt5/intents/[id]/ack/route")).POST;
  const cookie = `${DESK_SESSION_COOKIE}=${await mintDeskSessionCookieValue()}`;
  const req = (body?: unknown, headers: Record<string, string> = { cookie }) =>
    new Request("http://localhost/x", {
      method: body === undefined ? "GET" : "POST",
      headers: { "sec-fetch-site": "same-origin", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const origin = "https://enmyaku.apps.grok.bot";
  const issue = async () => {
    const { source } = await (await desk.POST(req({ action: "issue", origin }))).json();
    assert.ok(!/OrderSend|CTrade|PositionOpen/.test(source));
    return /BRIDGE_KEY "([0-9a-f]{64})"/.exec(source)![1];
  };
  const key = (k: string) => ({ "x-mt5-bridge-token": k });

  process.env.MT5_BRIDGE_TOKEN = "a".repeat(64);
  assert.equal(await isMt5BridgeTokenConfigured(), false);
  assert.equal((await requireMt5BridgeToken(req(undefined, key("a".repeat(64))))).ok, false);
  assert.equal((await desk.POST(req({ action: "issue", origin: 'https://x";' }))).status, 400);
  assert.equal((await desk.POST(req({ action: "issue", origin }, { cookie, "sec-fetch-site": "cross-site" }))).status, 401);

  const first = await issue();
  assert.equal((await requireMt5BridgeToken(req(undefined, key(await getCronToken())))).ok, false);
  assert.equal((await desk.GET(req(undefined, key(first)))).status, 401);
  const res = await hb(req({ mt5Login: "12345678", mt5Server: "S", connected: true, noteJa: "login=12345678" }, key(first)));
  const out = await res.json();
  assert.equal(out.executeOrders, false);
  assert.ok(!JSON.stringify(out).includes("12345678"));
  assert.equal((await (await desk.GET(req())).json()).connected, true);
  assert.deepEqual((await (await poll(req(undefined, key(first)))).json()).intents, []);
  assert.equal((await ack(req({ ok: true }, key(first)), { params: Promise.resolve({ id: intent.id }) })).status, 403);
  assert.equal((await hb(req({ mt5Login: 5 }, key(first)))).status, 200);

  const second = await issue();
  assert.equal((await hb(req({}, key(first)))).status, 401);
  assert.equal((await hb(req({}, key(second)))).status, 200);
  await desk.POST(req({ action: "revoke" }));
  assert.equal((await hb(req({}, key(second)))).status, 401);

  console.log(
    JSON.stringify({
      ok: true,
      AUTO_TRADE_HARD_OFF,
      executionBackend: executionBackend(),
      refuseCode: refuse.ok ? null : refuse.code,
      claimedId: intent.id,
      heartbeatFresh: isMt5BridgeHeartbeatFresh(after),
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
