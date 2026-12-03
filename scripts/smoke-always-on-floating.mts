/**
 * Smoke: always-on floating シグナル仮損益 + entry fill while desk closed.
 * Run: env -u DATABASE_URL npx tsx scripts/smoke-always-on-floating.mts
 */
import {
  autoEnterFromAlert,
  manageOpenPaper,
} from "../src/lib/paper/auto-entry.ts";
import { loadServerPaper } from "../src/lib/paper/server-store.ts";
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

const enter = await autoEnterFromAlert(alert);
console.log("enter", {
  opened: enter.opened,
  skipped: enter.skippedReason,
  positions: enter.paper.positions.length,
});

const mid = await manageOpenPaper(150.25);
console.log("mtm-mid", {
  mark: mid.mark,
  closed: mid.closed.length,
  floatSig: mid.floating?.signals.length,
  floatPos: mid.floating?.positions.length,
  sigPnl: mid.floating?.signals[0]?.pnl,
  posPnl: mid.floating?.positions[0]?.pnl,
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
  floatSig: hitTp.floating?.signals.length,
  floatPos: hitTp.floating?.positions.length,
  fixed: hitTp.fixedUpserted,
});

const fixed = await listFixedPnlSnapshots();
const paper = await loadServerPaper();
const after = await loadFloatingPnlState();
console.log("final", {
  positions: paper.positions.length,
  fixedKeys: fixed.map((f) => f.key),
  floatSig: after?.signals.length,
  floatPos: after?.positions.length,
});

if (!enter.opened) throw new Error("expected first auto-enter (closed-app fill)");
if (!mid.floating || mid.floating.signals.length < 1) {
  throw new Error("expected floating signal row at mid mark");
}
if (!mid.floating.positions.length) {
  throw new Error("expected floating position row at mid mark");
}
// 0.25 * 1 lot * 100000 notional = 25000 JPY
const expected = 25_000;
if (Math.abs((mid.floating.signals[0]?.pnl ?? 0) - expected) > 1) {
  throw new Error(
    `expected signal floating pnl ~${expected}, got ${mid.floating.signals[0]?.pnl}`,
  );
}
if (hitTp.closed.length !== 1 || hitTp.closed[0]?.reason !== "tp") {
  throw new Error("expected TP close");
}
if ((after?.positions.length ?? 0) !== 0) {
  throw new Error("expected no floating positions after TP");
}
if (!fixed.some((f) => f.key === "sig:smoke-float-1" || f.key.startsWith("pos:"))) {
  throw new Error("expected fixed snapshots after TP");
}
console.log("SMOKE_OK");
