/**
 * Smoke: Asia/Tokyo daily fixed-PnL bucketing (no DB).
 * Run: npx tsx scripts/smoke-fixed-pnl-daily.mts
 */
import {
  groupFixedPnlByTokyoDay,
  tokyoDayKey,
} from "../src/lib/pnl/fixed-overview.ts";

const jstMidnightish = Date.parse("2026-12-01T00:30:00+09:00");
const prevJstEvening = Date.parse("2026-11-30T23:30:00+09:00");
if (tokyoDayKey(jstMidnightish) !== "2026-12-01") {
  throw new Error(`expected 2026-12-01 got ${tokyoDayKey(jstMidnightish)}`);
}
if (tokyoDayKey(prevJstEvening) !== "2026-11-30") {
  throw new Error(`expected 2026-11-30 got ${tokyoDayKey(prevJstEvening)}`);
}

const daily = groupFixedPnlByTokyoDay([
  {
    key: "sig:d1",
    title: "a",
    when: prevJstEvening,
    zone: "tp",
    pnl: 3_000,
    kind: "signal",
  },
  {
    key: "sig:d2",
    title: "b",
    when: prevJstEvening,
    zone: "sl",
    pnl: -1_200,
    kind: "signal",
  },
  {
    key: "sig:d3",
    title: "c",
    when: jstMidnightish,
    zone: "tp",
    pnl: 500,
    kind: "signal",
  },
  {
    key: "pos:skip",
    title: "skip",
    when: jstMidnightish,
    zone: "tp",
    pnl: 999,
    kind: "position",
  },
]);
if (daily.length !== 2) {
  throw new Error(`expected 2 Tokyo days, got ${daily.length}`);
}
const d1130 = daily.find((d) => d.day === "2026-11-30");
const d1201 = daily.find((d) => d.day === "2026-12-01");
if (
  !d1130 ||
  d1130.profitSum !== 3_000 ||
  d1130.lossSum !== -1_200 ||
  d1130.net !== 1_800 ||
  d1130.count !== 2
) {
  throw new Error(`11/30 daily wrong: ${JSON.stringify(d1130)}`);
}
if (!d1201 || d1201.net !== 500 || d1201.count !== 1) {
  throw new Error(`12/01 daily wrong: ${JSON.stringify(d1201)}`);
}

console.log("SMOKE_OK", { daily });
