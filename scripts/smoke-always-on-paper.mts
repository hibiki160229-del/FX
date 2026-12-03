import {
  autoEnterFromAlert,
  manageOpenPaper,
} from "../src/lib/paper/auto-entry.ts";
import { loadServerPaper } from "../src/lib/paper/server-store.ts";

const alert = {
  id: "smoke-alert-1",
  side: "long" as const,
  labelJa: "買い" as const,
  title: "スモークBB",
  entryPrice: 150.0,
  takeProfit: 150.6,
  stopLoss: 149.7,
  rewardR: 2,
  strength: 0.8,
  reasons: ["smoke"],
  at: Math.floor(Date.now() / 1000),
  receivedAt: Date.now(),
};

const a = await autoEnterFromAlert(alert);
console.log("enter1", {
  opened: a.opened,
  skipped: a.skippedReason,
  positions: a.paper.positions.length,
  source: a.paper.positions[0]?.sourceAlertId,
});

const b = await autoEnterFromAlert(alert);
console.log("enter2-dup", {
  opened: b.opened,
  skipped: b.skippedReason,
  positions: b.paper.positions.length,
});

const m = await manageOpenPaper(150.7);
console.log("manage-tp", {
  closed: m.closed,
  positions: m.paper.positions.length,
  fixedUpserted: m.fixedUpserted,
});

const p = await loadServerPaper();
console.log("final", {
  balance: p.balance,
  positions: p.positions.length,
  history: p.history.map((h) => ({ note: h.note, pnl: h.pnl })),
});

if (!a.opened) throw new Error("expected first auto-enter");
if (b.opened || b.skippedReason !== "duplicate") {
  throw new Error("expected duplicate skip");
}
if (m.closed.length !== 1 || m.closed[0]?.reason !== "tp") {
  throw new Error("expected TP close");
}
if (p.positions.length !== 0) throw new Error("expected flat book");
console.log("SMOKE_OK");
