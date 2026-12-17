/**
 * Smoke: sticky-frozen notices must not re-enter シグナル仮損益 when mark
 * pulls back out of the TP/SL band (FX-144 flicker).
 * Run: env -u DATABASE_URL npx tsx scripts/smoke-float-no-resurrect.mts
 */
import { manageOpenPaper } from "../src/lib/paper/auto-entry.ts";
import { loadFloatingPnlState } from "../src/lib/push/floating-pnl-store.ts";
import { listFixedPnlSnapshots } from "../src/lib/push/fixed-pnl-store.ts";
import { prependServerNotice } from "../src/lib/push/server-notices.ts";

const alert = {
  id: "smoke-no-resurrect",
  side: "long" as const,
  labelJa: "買い" as const,
  title: "スモーク再出現禁止",
  entryPrice: 150.0,
  takeProfit: 150.4,
  stopLoss: 149.7,
  rewardR: 2,
  strength: 0.8,
  reasons: ["smoke-no-resurrect"],
  at: Math.floor(Date.now() / 1000),
  receivedAt: Date.now(),
};

await prependServerNotice(alert);

const open = await manageOpenPaper(150.2);
if (!open.floating || open.floating.signals.length < 1) {
  throw new Error("expected open float before TP");
}

const hit = await manageOpenPaper(150.5);
if (hit.signalFrozen.length < 1 || hit.signalFrozen[0]?.reason !== "tp") {
  throw new Error(`expected TP freeze, got ${JSON.stringify(hit.signalFrozen)}`);
}
if ((hit.floating?.signals.length ?? 0) !== 0) {
  throw new Error("expected empty floating after TP");
}

const fixed = await listFixedPnlSnapshots();
if (!fixed.some((f) => f.key === "sig:smoke-no-resurrect")) {
  throw new Error("expected sticky fixed row after TP");
}

// Mark pulls back out of the band — must NOT resurrect into floating.
const pullback = await manageOpenPaper(150.1);
const after = await loadFloatingPnlState();
const resurrected = (pullback.floating?.signals ?? []).some(
  (s) => s.key === "sig:smoke-no-resurrect",
);
const storedResurrected = (after?.signals ?? []).some(
  (s) => s.key === "sig:smoke-no-resurrect",
);
if (resurrected || storedResurrected) {
  throw new Error(
    "sticky-frozen notice resurrected into floating after mark pullback",
  );
}

console.log("SMOKE_OK float-no-resurrect");
