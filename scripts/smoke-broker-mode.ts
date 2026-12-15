/**
 * Smoke: durable demo|live mode + AUTO_TRADE_HARD_OFF.
 * Usage: npx tsx scripts/smoke-broker-mode.ts
 */
import assert from "node:assert/strict";
import {
  AUTO_TRADE_HARD_OFF,
  DEFAULT_BROKER_ACCOUNT_MODE,
  canPlaceLiveOrders,
  isAutoTradeEnabled,
  isBrokerAccountMode,
  loadBrokerAccountMode,
  placeLiveMarketOrder,
  resolveActiveBrokerEndpoint,
  saveBrokerAccountMode,
} from "../src/lib/broker";

async function main() {
  assert.equal(AUTO_TRADE_HARD_OFF, true);
  assert.equal(isAutoTradeEnabled(), false);
  assert.equal(canPlaceLiveOrders(), false);
  assert.equal(DEFAULT_BROKER_ACCOUNT_MODE, "demo");
  assert.equal(isBrokerAccountMode("demo"), true);
  assert.equal(isBrokerAccountMode("live"), true);
  assert.equal(isBrokerAccountMode("paper"), false);

  const initial = await loadBrokerAccountMode();
  assert.equal(initial.mode, "demo");

  const live = await saveBrokerAccountMode("live");
  assert.equal(live.mode, "live");
  assert.ok(live.updatedAtMs > 0);
  const afterLive = await loadBrokerAccountMode();
  assert.equal(afterLive.mode, "live");

  const demo = await saveBrokerAccountMode("demo");
  assert.equal(demo.mode, "demo");
  const afterDemo = await loadBrokerAccountMode();
  assert.equal(afterDemo.mode, "demo");

  const demoEp = resolveActiveBrokerEndpoint("demo");
  assert.equal(demoEp.apiHost, "https://api-fxpractice.oanda.com");
  const liveEp = resolveActiveBrokerEndpoint("live");
  assert.equal(liveEp.apiHost, "https://api-fxtrade.oanda.com");

  const refuse = await placeLiveMarketOrder({
    instrument: "USD_JPY",
    units: 1,
    side: "buy",
    mode: "live",
  });
  assert.equal(refuse.ok, false);
  if (!refuse.ok) {
    assert.equal(refuse.refused, true);
    assert.ok(
      refuse.code === "auto_trade_hard_off" ||
        refuse.code === "missing_live_secrets" ||
        refuse.code === "missing_mt5_bridge_token" ||
        refuse.code === "auto_trade_disabled",
    );
  }

  console.log(
    JSON.stringify({
      ok: true,
      AUTO_TRADE_HARD_OFF,
      isAutoTradeEnabled: isAutoTradeEnabled(),
      canPlaceLiveOrders: canPlaceLiveOrders(),
      modeAfter: afterDemo.mode,
      refuseCode: refuse.code,
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
