/**
 * Smoke: always-on floating シグナル仮損益 + notice-side TP freeze (no paper fill).
 * Run: env -u DATABASE_URL npx tsx scripts/smoke-always-on-floating.mts
 */
import { LOT_JPY_NOTIONAL } from "../src/lib/paper/broker.ts";
import { manageOpenPaper } from "../src/lib/paper/auto-entry.ts";
import { loadFloatingPnlState } from "../src/lib/push/floating-pnl-store.ts";
import { listFixedPnlSnapshots } from "../src/lib/push/fixed-pnl-store.ts";
import { prependServerNotice } from "../src/lib/push/server-notices.ts";

const alert = {
  id: "smoke-float-1",
  side: "long" as const,
  labelJa: "買い" as const,
  title: "スモーク浮動PnL",
  entryPrice: 150.0,
  takeProfit: 150.6,
  stopLoss: 149.7,
  rewardR: 2,
  strength: 0.8,
  reasons: ["smoke-float"],
  at: Math.floor(Date.now() / 1000),
  receivedAt: Date.now(),
};

await prependServerNotice(alert);

const mid = await manageOpenPaper(150.25);
console.log("mtm-mid", {
  mark: mid.mark,
  closed: mid.closed.length,
  signalFrozen: mid.signalFrozen.length,
  floatSig: mid.floating?.signals.length,
  floatPos: mid.floating?.positions.length,
  sigPnl: mid.floating?.signals[0]?.pnl,
});

const stored = await loadFloatingPnlState();
console.log("stored-float", {
  mark: stored?.mark,
  signals: stored?.signals.length,
  positions: stored?.positions.length,
});

const hitTp = await manageOpenPaper(150.7);
console.log("mtm-tp", {
  closed: hitTp.closed,
  signalFrozen: hitTp.signalFrozen,
  floatSig: hitTp.floating?.signals.length,
  floatPos: hitTp.floating?.positions.length,
  fixed: hitTp.fixedUpserted,
});

const fixed = await listFixedPnlSnapshots();
const after = await loadFloatingPnlState();
console.log("final", {
  fixedKeys: fixed.map((f) => f.key),
  floatSig: after?.signals.length,
  floatPos: after?.positions.length,
});

if (!mid.floating || mid.floating.signals.length < 1) {
  throw new Error("expected floating signal row at mid mark");
}
if ((mid.floating.positions.length ?? 0) !== 0) {
  throw new Error("expected no paper floating positions (notice-side only)");
}
// 0.25 * 1 lot * 30000 notional = 7500 JPY
const expected = 0.25 * LOT_JPY_NOTIONAL;
if (Math.abs((mid.floating.signals[0]?.pnl ?? 0) - expected) > 1) {
  throw new Error(
    `expected signal floating pnl ~${expected}, got ${mid.floating.signals[0]?.pnl}`,
  );
}
if (hitTp.signalFrozen.length < 1 || hitTp.signalFrozen[0]?.reason !== "tp") {
  throw new Error("expected notice-side TP freeze");
}
if ((after?.signals.length ?? 0) !== 0) {
  throw new Error("expected no floating signals after TP freeze");
}
if (!fixed.some((f) => f.key === "sig:smoke-float-1")) {
  throw new Error("expected fixed snapshot for notice after TP");
}
console.log("SMOKE_OK");
