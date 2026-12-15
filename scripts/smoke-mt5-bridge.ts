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

  // Token gate without env → not configured.
  const prev = process.env.MT5_BRIDGE_TOKEN;
  delete process.env.MT5_BRIDGE_TOKEN;
  assert.equal(isMt5BridgeTokenConfigured(), false);
  const missing = requireMt5BridgeToken(
    new Request("http://localhost/api/broker/mt5/heartbeat"),
  );
  assert.equal(missing.ok, false);

  process.env.MT5_BRIDGE_TOKEN = "test-bridge-token-smoke";
  assert.equal(isMt5BridgeTokenConfigured(), true);
  const bad = requireMt5BridgeToken(
    new Request("http://localhost/x", {
      headers: { Authorization: "Bearer wrong" },
    }),
  );
  assert.equal(bad.ok, false);
  const good = requireMt5BridgeToken(
    new Request("http://localhost/x", {
      headers: { Authorization: "Bearer test-bridge-token-smoke" },
    }),
  );
  assert.equal(good.ok, true);

  if (prev === undefined) delete process.env.MT5_BRIDGE_TOKEN;
  else process.env.MT5_BRIDGE_TOKEN = prev;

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
