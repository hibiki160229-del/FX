/**
 * Smoke: carry open floats that aged out of the notice feed.
 * Run: npx tsx scripts/smoke-floating-carry.mts
 */
import { LOT_JPY_NOTIONAL } from "../src/lib/paper/broker.ts";
import { carryForwardFloatingSignals } from "../src/lib/pnl/floating-carry.ts";
import type { FloatingSignalRow } from "../src/lib/push/floating-pnl-store.ts";

function row(
  partial: Partial<FloatingSignalRow> & Pick<FloatingSignalRow, "key" | "noticeId">,
): FloatingSignalRow {
  return {
    side: "long",
    labelJa: "買い",
    title: partial.title ?? partial.noticeId,
    when: partial.when ?? 1_000,
    entryPrice: partial.entryPrice ?? 160,
    takeProfit: partial.takeProfit ?? 161,
    stopLoss: partial.stopLoss ?? 159,
    pnl: partial.pnl ?? 0,
    move: partial.move ?? 0,
    valuedAt: partial.valuedAt ?? 160,
    ...partial,
  };
}

const fromNotices = [
  row({ key: "sig:new", noticeId: "new", when: 3_000, title: "still-in-feed" }),
];
const prev = [
  row({ key: "sig:new", noticeId: "new", when: 3_000, title: "stale-title" }),
  row({
    key: "sig:aged",
    noticeId: "aged",
    when: 2_000,
    title: "aged-out",
    entryPrice: 160,
    takeProfit: 162,
    stopLoss: 158,
  }),
  row({
    key: "sig:hit",
    noticeId: "hit",
    when: 1_500,
    title: "should-freeze",
    entryPrice: 160,
    takeProfit: 160.4,
    stopLoss: 159,
  }),
  row({
    key: "sig:fixed",
    noticeId: "fixed",
    when: 1_200,
    title: "already-fixed",
  }),
];

{
  const r = carryForwardFloatingSignals({
    mark: 160.5,
    lots: 1,
    fromNotices,
    prev,
    fixedKeys: new Set(["sig:fixed"]),
    wipeEpoch: 0,
    cutoffMs: 0,
  });
  const keys = r.signals.map((s) => s.key).sort();
  if (keys.join(",") !== "sig:aged,sig:new") {
    throw new Error(`expected aged+new open, got ${keys.join(",")}`);
  }
  if (r.newlyFrozen.length !== 1 || r.newlyFrozen[0]?.key !== "sig:hit") {
    throw new Error(`expected sig:hit freeze, got ${JSON.stringify(r.newlyFrozen)}`);
  }
  const aged = r.signals.find((s) => s.key === "sig:aged");
  const expected = 0.5 * LOT_JPY_NOTIONAL;
  if (!aged || Math.abs(aged.pnl - expected) > 1) {
    throw new Error(`aged pnl expected ~${expected}, got ${aged?.pnl}`);
  }
  const kept = r.signals.find((s) => s.key === "sig:new");
  if (!kept || kept.title !== "still-in-feed") {
    throw new Error("fromNotices row must win over prev on same key");
  }
}

{
  // Empty notice rebuild must not wipe prior opens (server-side shrink).
  const r = carryForwardFloatingSignals({
    mark: 160.2,
    lots: 1,
    fromNotices: [],
    prev: [row({ key: "sig:only", noticeId: "only", when: 9 })],
    fixedKeys: new Set(),
  });
  if (r.signals.length !== 1 || r.signals[0]?.key !== "sig:only") {
    throw new Error("empty fromNotices must carry prior open");
  }
}

console.log("SMOKE_OK floating-carry");
