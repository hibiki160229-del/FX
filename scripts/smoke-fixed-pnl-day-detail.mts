/**
 * Smoke: calendar day-detail (tap a day) uses exactly the rows that make up
 * that cell's net, sorted by 決済時刻; entry/exit price display helpers.
 * Run: npx tsx scripts/smoke-fixed-pnl-day-detail.mts
 */
import { LOT_JPY_NOTIONAL } from "../src/lib/paper/broker.ts";
import { pricePnlJpy } from "../src/lib/paper/pnl.ts";
import {
  fixedPnlCalendarDay,
  fixedPnlEntryPrice,
  fixedPnlRowsForTokyoDay,
  fixedPnlSettleMs,
  groupFixedPnlByTokyoDay,
  summarizeFixedPnl,
  type FixedPnlOverviewRow,
} from "../src/lib/pnl/fixed-overview.ts";

const t = (iso: string) => Date.parse(iso);

const rows: FixedPnlOverviewRow[] = [
  // Tue 12/15: three settles, out of order, one entered Mon.
  { key: "sig:a", title: "a", when: t("2026-12-15T09:00:00+09:00"), settledAt: t("2026-12-15T14:20:00+09:00"), zone: "tp", pnl: 2_400, kind: "signal", side: "long", entryPrice: 156.1, exitPrice: 156.18 },
  { key: "sig:b", title: "b", when: t("2026-12-14T22:10:00+09:00"), settledAt: t("2026-12-15T01:05:00+09:00"), zone: "sl", pnl: -1_500, kind: "signal", side: "short", exitPrice: 156.25 },
  { key: "sig:c", title: "c", when: t("2026-12-15T10:00:00+09:00"), settledAt: t("2026-12-15T10:30:00+09:00"), zone: "tp", pnl: 900, kind: "signal" },
  // Notice Tue but settle Wed — belongs to Wed only.
  { key: "sig:d", title: "d", when: t("2026-12-15T23:50:00+09:00"), settledAt: t("2026-12-16T00:10:00+09:00"), zone: "tp", pnl: 600, kind: "signal" },
  // Legacy row without settledAt — falls back to when (Wed).
  { key: "sig:e", title: "e", when: t("2026-12-16T08:00:00+09:00"), zone: "sl", pnl: -300, kind: "signal" },
  // Sunday settle — not on calendar.
  { key: "sig:sun", title: "sun", when: t("2026-12-20T09:00:00+09:00"), settledAt: t("2026-12-20T11:00:00+09:00"), zone: "tp", pnl: 4_000, kind: "signal" },
  // Paper 建玉 — never notice-side.
  { key: "pos:p", title: "p", when: t("2026-12-15T12:00:00+09:00"), settledAt: t("2026-12-15T12:30:00+09:00"), zone: "tp", pnl: 7_777, kind: "position" },
];

const overview = summarizeFixedPnl(rows);
const daily = groupFixedPnlByTokyoDay(overview.items);

for (const d of daily) {
  const dayRows = fixedPnlRowsForTokyoDay(overview.items, d.day);
  const net = dayRows.reduce((s, r) => s + r.pnl, 0);
  if (dayRows.length !== d.count || net !== d.net) {
    throw new Error(
      `day ${d.day}: detail ${dayRows.length}件/${net} ≠ calendar ${d.count}件/${d.net}`,
    );
  }
  if (dayRows.some((r) => fixedPnlCalendarDay(r) !== d.day)) {
    throw new Error(`day ${d.day}: detail row from another day`);
  }
  for (let i = 1; i < dayRows.length; i++) {
    if (fixedPnlSettleMs(dayRows[i - 1]) > fixedPnlSettleMs(dayRows[i])) {
      throw new Error(`day ${d.day}: detail must sort by 決済 asc`);
    }
  }
}

const tue = fixedPnlRowsForTokyoDay(overview.items, "2026-12-15").map((r) => r.key);
if (tue.join(",") !== "sig:b,sig:c,sig:a") {
  throw new Error(`12/15 expected b,c,a by 決済 got ${tue}`);
}
const wed = fixedPnlRowsForTokyoDay(overview.items, "2026-12-16").map((r) => r.key);
if (wed.join(",") !== "sig:d,sig:e") {
  throw new Error(`12/16 expected d,e got ${wed}`);
}
if (fixedPnlRowsForTokyoDay(overview.items, "2026-12-20").length !== 0) {
  throw new Error("Sunday detail must be empty (not on calendar)");
}
if (fixedPnlRowsForTokyoDay(overview.items, "2026-12-17").length !== 0) {
  throw new Error("day without settles must be empty");
}
if (fixedPnlRowsForTokyoDay(rows, "2026-12-15").some((r) => r.key.startsWith("pos:"))) {
  throw new Error("pos: rows must not appear in day detail");
}

// Detail fields survive summarize; bogus prices dropped.
const a = overview.items.find((r) => r.key === "sig:a");
if (!a || a.side !== "long" || a.entryPrice !== 156.1 || a.exitPrice !== 156.18) {
  throw new Error(`summarize must keep side/prices: ${JSON.stringify(a)}`);
}
const legacyTs = summarizeFixedPnl([
  { key: "sig:ts", title: "ts", when: 1, zone: "tp", pnl: 10, kind: "signal", side: "long", exitPrice: t("2026-12-15T00:00:00Z") },
]).items[0];
if (legacyTs.exitPrice !== undefined) {
  throw new Error("timestamp-like valuedAt must not show as exit price");
}

// Entry price: stored wins; else derived from frozen yen (exact to 3 dp).
if (fixedPnlEntryPrice(a, LOT_JPY_NOTIONAL) !== 156.1) {
  throw new Error("stored entryPrice must win");
}
for (const side of ["long", "short"] as const) {
  const entry = 155.4237;
  const exit = side === "long" ? 155.6012 : 155.2891;
  const pnl = pricePnlJpy(side, entry, exit, 1);
  const derived = fixedPnlEntryPrice(
    { key: "sig:x", title: "x", when: 0, zone: "tp", pnl, side, exitPrice: exit },
    LOT_JPY_NOTIONAL,
  );
  if (derived == null || derived.toFixed(3) !== entry.toFixed(3)) {
    throw new Error(`${side}: derived entry ${derived} ≠ ${entry.toFixed(3)}`);
  }
}
if (
  fixedPnlEntryPrice(
    { key: "sig:y", title: "y", when: 0, zone: "tp", pnl: 100, exitPrice: 150 },
    LOT_JPY_NOTIONAL,
  ) !== null
) {
  throw new Error("no side → no derived entry");
}

console.log("SMOKE_OK fixed-pnl-day-detail", {
  days: daily.map((d) => `${d.day}:${d.count}件/${d.net}`),
  tue,
  wed,
});
