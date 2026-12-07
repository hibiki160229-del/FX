/**
 * Smoke: 固定仮損益 overview invariants + wipe-local behavior.
 * Run: env -u DATABASE_URL npx tsx scripts/smoke-fixed-pnl-overview.mts
 */
import { LOT_JPY_NOTIONAL } from "../src/lib/paper/broker.ts";
import { pricePnlJpy } from "../src/lib/paper/pnl.ts";
import {
  fixedOverviewConsistent,
  normalizeFixedPnlYen,
  summarizeFixedPnl,
} from "../src/lib/pnl/fixed-overview.ts";
import {
  clearFixedPnlSnapshots,
  getFixedPnlWipeEpoch,
  listFixedPnlSnapshots,
  upsertFixedPnlSnapshots,
} from "../src/lib/push/fixed-pnl-store.ts";

if (LOT_JPY_NOTIONAL !== 30_000) {
  throw new Error(`expected LOT_JPY_NOTIONAL=30000 got ${LOT_JPY_NOTIONAL}`);
}

// Fractional move must round to integer yen so display sums match counts.
const rawish = pricePnlJpy("long", 150, 150 + 0.123456, 1);
if (!Number.isInteger(rawish)) {
  throw new Error(`pricePnlJpy must return integer yen, got ${rawish}`);
}

const mixedScale = summarizeFixedPnl(
  [
    {
      key: "sig:a",
      title: "旧100kスケールっぽい",
      when: 1,
      zone: "tp",
      pnl: 100_000 * 0.1, // 10000
      kind: "signal",
    },
    {
      key: "sig:b",
      title: "30k",
      when: 2,
      zone: "sl",
      pnl: -(30_000 * 0.05), // -1500
      kind: "signal",
    },
    {
      key: "pos:orphan",
      title: "建玉は除外",
      when: 3,
      zone: "tp",
      pnl: 9999,
      kind: "position",
    },
    {
      key: "sig:flat",
      title: "ゼロ",
      when: 4,
      zone: "tp",
      pnl: -0,
      kind: "signal",
    },
  ],
  { fromMs: 0 },
);

if (!fixedOverviewConsistent(mixedScale)) {
  throw new Error("overview inconsistent");
}
if (mixedScale.items.length !== 3) {
  throw new Error(`expected 3 notice-side rows, got ${mixedScale.items.length}`);
}
if (
  mixedScale.profits.length + mixedScale.losses.length + mixedScale.flat.length !==
  mixedScale.items.length
) {
  throw new Error("count parts != total");
}
if (mixedScale.profitSum + mixedScale.lossSum !== mixedScale.total) {
  throw new Error("yen parts != total");
}
if (normalizeFixedPnlYen(-0) !== 0) {
  throw new Error("normalize must kill -0");
}

const now = Date.now();
await upsertFixedPnlSnapshots([
  {
    key: "sig:smoke-fixed-1",
    title: "wipe smoke",
    when: now - 60_000,
    zone: "tp",
    pnl: 9_000,
    kind: "signal",
    side: "long",
    valuedAt: 150.3,
    updatedAt: now,
  },
  {
    key: "pos:smoke-legacy",
    title: "legacy pos",
    when: now - 30_000,
    zone: "sl",
    pnl: -3_000,
    kind: "position",
    side: "sell",
    valuedAt: 149.9,
    updatedAt: now,
  },
]);

const before = await listFixedPnlSnapshots();
if (!before.some((r) => r.key === "sig:smoke-fixed-1")) {
  throw new Error("expected signal row listed");
}
if (before.some((r) => r.key.startsWith("pos:"))) {
  throw new Error("position rows must not appear in notice-side list");
}

const wiped = await clearFixedPnlSnapshots();
if (wiped.remaining !== 0) {
  throw new Error(`expected remaining 0 after wipe, got ${wiped.remaining}`);
}
if (wiped.deleted < 1) {
  throw new Error("expected deleted >= 1");
}
const epoch = await getFixedPnlWipeEpoch();
if (epoch !== wiped.wipeEpoch || epoch <= 0) {
  throw new Error("wipe epoch not persisted");
}
const after = await listFixedPnlSnapshots();
if (after.length !== 0) {
  throw new Error("list must be empty after wipe");
}

// Pre-wipe notice must not re-enter after upsert
const rejected = await upsertFixedPnlSnapshots([
  {
    key: "sig:smoke-fixed-1",
    title: "should reject",
    when: now - 60_000,
    zone: "tp",
    pnl: 9_000,
    kind: "signal",
    side: "long",
    valuedAt: 150.3,
    updatedAt: Date.now(),
  },
]);
if (rejected.count !== 0) {
  throw new Error("pre-wipe when must stay out after wipeEpoch");
}

const freshWhen = epoch + 1_000;
const accepted = await upsertFixedPnlSnapshots([
  {
    key: "sig:smoke-fixed-fresh",
    title: "post-wipe",
    when: freshWhen,
    zone: "tp",
    pnl: 0.4 * LOT_JPY_NOTIONAL,
    kind: "signal",
    side: "long",
    valuedAt: 150.4,
    updatedAt: Date.now(),
  },
]);
if (accepted.count !== 1) {
  throw new Error(`expected 1 fresh row, got ${accepted.count}`);
}
const listed = await listFixedPnlSnapshots();
const fresh = listed.find((r) => r.key === "sig:smoke-fixed-fresh");
if (!fresh || fresh.pnl !== Math.round(0.4 * LOT_JPY_NOTIONAL)) {
  throw new Error(`fresh pnl scale wrong: ${fresh?.pnl}`);
}
const overview = summarizeFixedPnl(listed, { fromMs: epoch });
if (!fixedOverviewConsistent(overview)) {
  throw new Error("post-wipe overview inconsistent");
}

console.log("SMOKE_OK", {
  lot: LOT_JPY_NOTIONAL,
  wipedDeleted: wiped.deleted,
  wipeEpoch: epoch,
  overview: {
    items: overview.items.length,
    profits: overview.profits.length,
    losses: overview.losses.length,
    flat: overview.flat.length,
    profitSum: overview.profitSum,
    lossSum: overview.lossSum,
    total: overview.total,
  },
});
