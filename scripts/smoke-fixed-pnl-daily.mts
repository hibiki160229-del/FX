/**
 * Smoke: Asia/Tokyo daily fixed-PnL bucketing (no DB).
 * Settle day (settledAt / updatedAt), not notice when.
 * Mon–Sat included; Sunday (FX closed) skipped.
 * Run: npx tsx scripts/smoke-fixed-pnl-daily.mts
 */
import {
  fixedPnlSettleMs,
  groupFixedPnlByTokyoDay,
  isTokyoFxClosedDay,
  isTokyoWeekendDay,
  tokyoDayKey,
} from "../src/lib/pnl/fixed-overview.ts";

const jstMidnightish = Date.parse("2026-12-01T00:30:00+09:00"); // Tue
const prevJstEvening = Date.parse("2026-11-30T23:30:00+09:00"); // Mon
const satJst = Date.parse("2026-12-05T08:00:00+09:00"); // Sat morning
const sunJst = Date.parse("2026-12-06T18:00:00+09:00"); // Sun
/** Notice Mon evening, freeze Tue — calendar must use Tue. */
const noticeMon = Date.parse("2026-11-30T21:00:00+09:00");
const settleTue = Date.parse("2026-12-01T10:15:00+09:00");

if (tokyoDayKey(jstMidnightish) !== "2026-12-01") {
  throw new Error(`expected 2026-12-01 got ${tokyoDayKey(jstMidnightish)}`);
}
if (tokyoDayKey(prevJstEvening) !== "2026-11-30") {
  throw new Error(`expected 2026-11-30 got ${tokyoDayKey(prevJstEvening)}`);
}
if (isTokyoFxClosedDay("2026-12-05")) {
  throw new Error("Saturday must NOT be FX-closed (Asia morning open)");
}
if (!isTokyoFxClosedDay("2026-12-06") || !isTokyoWeekendDay("2026-12-06")) {
  throw new Error("Dec 6 2026 (Sun) must be FX-closed in Tokyo");
}
if (isTokyoFxClosedDay("2026-11-30") || isTokyoFxClosedDay("2026-12-01")) {
  throw new Error("Mon/Tue must not count as FX-closed");
}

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
    key: "sig:cross-day",
    title: "notice Mon, settle Tue",
    when: noticeMon,
    settledAt: settleTue,
    zone: "tp",
    pnl: 1_100,
    kind: "signal",
  },
  {
    key: "sig:sat",
    title: "saturday settle",
    when: prevJstEvening,
    settledAt: satJst,
    zone: "tp",
    pnl: 9_999,
    kind: "signal",
  },
  {
    key: "sig:sun",
    title: "sunday settle skipped",
    when: sunJst,
    settledAt: sunJst,
    zone: "sl",
    pnl: -4_444,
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
  throw new Error(`expected 3 Tokyo trade days (Mon/Tue/Sat), got ${daily.length}: ${JSON.stringify(daily)}`);
}
if (daily.some((d) => isTokyoFxClosedDay(d.day))) {
  throw new Error(`Sunday leaked into daily totals: ${JSON.stringify(daily)}`);
}
const d1130 = daily.find((d) => d.day === "2026-11-30");
const d1201 = daily.find((d) => d.day === "2026-12-01");
const d1205 = daily.find((d) => d.day === "2026-12-05");
if (
  !d1130 ||
  d1130.profitSum !== 3_000 ||
  d1130.lossSum !== -1_200 ||
  d1130.net !== 1_800 ||
  d1130.count !== 2
) {
  throw new Error(`11/30 daily wrong: ${JSON.stringify(d1130)}`);
}
// Tue: live midnight 500 + cross-day settle 1_100
if (!d1201 || d1201.net !== 1_600 || d1201.count !== 2) {
  throw new Error(`12/01 daily wrong (settle-day): ${JSON.stringify(d1201)}`);
}
if (!d1205 || d1205.net !== 9_999 || d1205.count !== 1) {
  throw new Error(`Sat 12/05 daily wrong: ${JSON.stringify(d1205)}`);
}

const cross = {
  key: "x",
  title: "t",
  when: noticeMon,
  settledAt: settleTue,
  zone: "tp" as const,
  pnl: 1,
  kind: "signal" as const,
};
if (fixedPnlSettleMs(cross) !== settleTue) {
  throw new Error("fixedPnlSettleMs must prefer settledAt over when");
}
if (
  fixedPnlSettleMs({
    key: "y",
    title: "t",
    when: noticeMon,
    zone: "tp",
    pnl: 1,
  }) !== noticeMon
) {
  throw new Error("fixedPnlSettleMs falls back to when");
}

console.log("SMOKE_OK", { daily });
