/**
 * Smoke: settle-day sticky — no calendar flip after freeze time is known;
 * notice-time stamp may upgrade once to a later freeze.
 * Run: npx tsx scripts/smoke-fixed-pnl-settle-sticky.mts
 */
import {
  fixedPnlSettleMs,
  groupFixedPnlByTokyoDay,
} from "../src/lib/pnl/fixed-overview.ts";
import {
  mergeFixedPnlRows,
  type FixedPnlLocalRow,
} from "../src/lib/pnl/fixed-storage.ts";

const noticeWhen = Date.parse("2026-12-14T10:00:00+09:00"); // Sun→skipped; use Mon
const noticeMon = Date.parse("2026-12-14T21:00:00+09:00"); // Mon evening JST
const freezeTue = Date.parse("2026-12-15T11:00:00+09:00"); // Tue freeze

const legacy: FixedPnlLocalRow = {
  key: "sig:legacy",
  title: "legacy",
  when: noticeMon,
  zone: "tp",
  pnl: 5_000,
  kind: "signal",
  // no updatedAt — calendar falls back to when
};

const withFreeze: FixedPnlLocalRow = {
  ...legacy,
  updatedAt: freezeTue,
};

// Fill missing settle from incoming (server/live freeze time).
{
  const merged = mergeFixedPnlRows([legacy], [withFreeze]);
  if (merged.length !== 1 || merged[0].updatedAt !== freezeTue) {
    throw new Error(`expected fill updatedAt: ${JSON.stringify(merged)}`);
  }
  if (merged[0].pnl !== 5_000) {
    throw new Error("fill must not rewrite sticky pnl");
  }
}

// Notice-time stamp (== when) may upgrade once to a later freeze.
{
  const stamped: FixedPnlLocalRow = {
    ...legacy,
    updatedAt: noticeMon,
  };
  const merged = mergeFixedPnlRows([stamped], [withFreeze]);
  if (merged[0].updatedAt !== freezeTue) {
    throw new Error(`expected when-stamp upgrade: ${JSON.stringify(merged)}`);
  }
}

// Real freeze settle must not move backward / sideways.
{
  const settled: FixedPnlLocalRow = {
    ...legacy,
    updatedAt: freezeTue,
  };
  const laterNoise: FixedPnlLocalRow = {
    ...legacy,
    updatedAt: freezeTue + 86_400_000,
    pnl: 9_999,
  };
  const merged = mergeFixedPnlRows([settled], [laterNoise]);
  if (merged[0].updatedAt !== freezeTue || merged[0].pnl !== 5_000) {
    throw new Error(`settle+pnl must stay sticky: ${JSON.stringify(merged)}`);
  }
}

// Calendar: after upgrade, day is freeze day not notice day.
{
  const merged = mergeFixedPnlRows(
    [{ ...legacy, updatedAt: noticeMon }],
    [withFreeze],
  );
  const row = {
    key: merged[0].key,
    title: merged[0].title,
    when: merged[0].when,
    zone: merged[0].zone as "tp" | "sl",
    pnl: merged[0].pnl,
    settledAt: merged[0].updatedAt,
  };
  if (fixedPnlSettleMs(row) !== freezeTue) {
    throw new Error("settle ms must be freeze time");
  }
  const daily = groupFixedPnlByTokyoDay([row]);
  if (daily.length !== 1 || daily[0].day !== "2026-12-15" || daily[0].net !== 5_000) {
    throw new Error(`calendar day wrong: ${JSON.stringify(daily)}`);
  }
}

void noticeWhen;
console.log("SMOKE_OK fixed-pnl-settle-sticky");
