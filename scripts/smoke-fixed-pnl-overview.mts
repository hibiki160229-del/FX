/**
 * Smoke: 固定仮損益 overview invariants + wipe-local behavior.
 * Run: env -u DATABASE_URL npx tsx scripts/smoke-fixed-pnl-overview.mts
 */
import { LOT_JPY_NOTIONAL } from "../src/lib/paper/broker.ts";
import { pricePnlJpy } from "../src/lib/paper/pnl.ts";
import {
  fixedOverviewConsistent,
  groupFixedPnlByTokyoDay,
  isTokyoFxClosedDay,
  normalizeFixedPnlYen,
  summarizeFixedPnl,
  tokyoDayKey,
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

// Asia/Tokyo day bucketing: same UTC instant near midnight can differ by JST day.
const jstMidnightish = Date.parse("2026-12-01T00:30:00+09:00");
const prevJstEvening = Date.parse("2026-11-30T23:30:00+09:00");
if (tokyoDayKey(jstMidnightish) !== "2026-12-01") {
  throw new Error(`expected 2026-12-01 got ${tokyoDayKey(jstMidnightish)}`);
}
if (tokyoDayKey(prevJstEvening) !== "2026-11-30") {
  throw new Error(`expected 2026-11-30 got ${tokyoDayKey(prevJstEvening)}`);
}

const satJst = Date.parse("2026-12-05T12:00:00+09:00");
const sunJst = Date.parse("2026-12-06T12:00:00+09:00");
const noticeMon = Date.parse("2026-11-30T21:00:00+09:00");
const settleTue = Date.parse("2026-12-01T10:15:00+09:00");
const daily = groupFixedPnlByTokyoDay([
  {
    key: "sig:d1",
    title: "a",
    when: prevJstEvening,
    settledAt: prevJstEvening,
    zone: "tp",
    pnl: 3_000,
    kind: "signal",
  },
  {
    key: "sig:d2",
    title: "b",
    when: prevJstEvening,
    settledAt: prevJstEvening,
    zone: "sl",
    pnl: -1_200,
    kind: "signal",
  },
  {
    key: "sig:d3",
    title: "c",
    when: jstMidnightish,
    settledAt: jstMidnightish,
    zone: "tp",
    pnl: 500,
    kind: "signal",
  },
  {
    key: "sig:cross",
    title: "notice Mon settle Tue",
    when: noticeMon,
    settledAt: settleTue,
    zone: "tp",
    pnl: 700,
    kind: "signal",
  },
  {
    key: "sig:sat",
    title: "saturday",
    when: satJst,
    settledAt: satJst,
    zone: "tp",
    pnl: 8_888,
    kind: "signal",
  },
  {
    key: "sig:sun",
    title: "sunday skipped",
    when: sunJst,
    settledAt: sunJst,
    zone: "sl",
    pnl: -1,
    kind: "signal",
  },
  {
    key: "pos:skip",
    title: "skip",
    when: jstMidnightish,
    settledAt: jstMidnightish,
    zone: "tp",
    pnl: 999,
    kind: "position",
  },
]);
if (daily.length !== 3) {
  throw new Error(`expected 3 Tokyo trade days (Mon/Tue/Sat), got ${daily.length}`);
}
if (daily.some((d) => isTokyoFxClosedDay(d.day))) {
  throw new Error(`Sunday leaked: ${JSON.stringify(daily)}`);
}
const d1130 = daily.find((d) => d.day === "2026-11-30");
const d1201 = daily.find((d) => d.day === "2026-12-01");
const d1205 = daily.find((d) => d.day === "2026-12-05");
if (!d1130 || d1130.profitSum !== 3_000 || d1130.lossSum !== -1_200 || d1130.net !== 1_800) {
  throw new Error(`11/30 daily wrong: ${JSON.stringify(d1130)}`);
}
if (!d1201 || d1201.net !== 1_200 || d1201.count !== 2) {
  throw new Error(`12/01 settle-day wrong: ${JSON.stringify(d1201)}`);
}
if (!d1205 || d1205.net !== 8_888 || d1205.count !== 1) {
  throw new Error(`Sat daily wrong: ${JSON.stringify(d1205)}`);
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

// Sticky freeze: rewrite attempts must not change pnl / zone / valuedAt.
const stickyAttempt = await upsertFixedPnlSnapshots([
  {
    key: "sig:smoke-fixed-fresh",
    title: "should stay sticky",
    when: freshWhen,
    zone: "sl",
    pnl: -99_999,
    kind: "signal",
    side: "long",
    valuedAt: 1,
    updatedAt: Date.now(),
  },
]);
if (stickyAttempt.upserted !== 0) {
  throw new Error(`sticky rewrite must upsert 0, got ${stickyAttempt.upserted}`);
}
const still = (await listFixedPnlSnapshots()).find(
  (r) => r.key === "sig:smoke-fixed-fresh",
);
if (
  !still ||
  still.pnl !== Math.round(0.4 * LOT_JPY_NOTIONAL) ||
  still.zone !== "tp" ||
  still.valuedAt !== 150.4
) {
  throw new Error(`sticky freeze rewritten: ${JSON.stringify(still)}`);
}

// Former MAX=60 sliding window rewrote day nets — keep >60 rows sticky.
const bulkWhen = epoch + 2_000;
const bulk = Array.from({ length: 75 }, (_, i) => ({
  key: `sig:smoke-bulk-${i}`,
  title: `bulk ${i}`,
  when: bulkWhen + i,
  zone: "tp" as const,
  pnl: 1_000,
  kind: "signal" as const,
  side: "long" as const,
  valuedAt: 150,
  updatedAt: Date.now(),
}));
const bulkResult = await upsertFixedPnlSnapshots(bulk);
if (bulkResult.upserted !== 75) {
  throw new Error(`expected 75 new bulk rows, got ${bulkResult.upserted}`);
}
const afterBulk = await listFixedPnlSnapshots();
const oldestBulk = afterBulk.find((r) => r.key === "sig:smoke-bulk-0");
if (!oldestBulk) {
  throw new Error("oldest of 75 freezes must remain (no MAX=60 eviction)");
}
if (afterBulk.length < 76) {
  throw new Error(`expected ≥76 rows after bulk, got ${afterBulk.length}`);
}

// No history cap: the former 500-row soft-trim must not evict anything.
const manyWhen = epoch + 10_000;
const manyBase = Date.now();
const MANY = 620;
for (let start = 0; start < MANY; start += 200) {
  const batch = Array.from({ length: Math.min(200, MANY - start) }, (_, k) => {
    const i = start + k;
    return {
      key: `sig:smoke-many-${i}`,
      title: `many ${i}`,
      when: manyWhen + i,
      zone: (i % 3 === 0 ? "sl" : "tp") as "tp" | "sl",
      pnl: i % 3 === 0 ? -600 : 900,
      kind: "signal" as const,
      side: "long" as const,
      valuedAt: 150,
      updatedAt: manyBase + i,
    };
  });
  const r = await upsertFixedPnlSnapshots(batch);
  if (r.upserted !== batch.length) {
    throw new Error(`many batch @${start}: upserted ${r.upserted}/${batch.length}`);
  }
}
const afterMany = await listFixedPnlSnapshots();
const expectedAll = afterBulk.length + MANY;
if (afterMany.length !== expectedAll) {
  throw new Error(`expected all ${expectedAll} rows kept, got ${afterMany.length}`);
}
for (const k of ["sig:smoke-many-0", "sig:smoke-bulk-0", "sig:smoke-fixed-fresh"]) {
  if (!afterMany.some((r) => r.key === k)) {
    throw new Error(`${k} evicted after ${MANY} more freezes (history must be uncapped)`);
  }
}
const manyOverview = summarizeFixedPnl(
  afterMany.map((r) => ({ ...r, settledAt: r.updatedAt })),
);
if (manyOverview.items.length !== expectedAll || !fixedOverviewConsistent(manyOverview)) {
  throw new Error(`uncapped overview mismatch: ${manyOverview.items.length}`);
}
const manyDays = groupFixedPnlByTokyoDay(manyOverview.items);
const dayCount = manyDays.reduce((s, d) => s + d.count, 0);
const dayNet = manyDays.reduce((s, d) => s + d.net, 0);
const offCalendar = manyOverview.items.filter((r) =>
  isTokyoFxClosedDay(tokyoDayKey(r.settledAt ?? r.when)),
);
const offNet = offCalendar.reduce((s, r) => s + r.pnl, 0);
if (dayCount + offCalendar.length !== expectedAll || dayNet + offNet !== manyOverview.total) {
  throw new Error("calendar day totals must cover every uncapped row");
}

console.log("SMOKE_OK", {
  lot: LOT_JPY_NOTIONAL,
  wipedDeleted: wiped.deleted,
  wipeEpoch: epoch,
  sticky: true,
  retainedBeyond60: afterBulk.length,
  retainedBeyond500: afterMany.length,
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
