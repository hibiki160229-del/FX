/**
 * Smoke: opposite buy+sell keep-one (BT WR → return → score).
 * Run: npx tsx scripts/smoke-opposite-signal-block.mts
 */
import {
  btSnapshotForAlert,
  buildRuleBtLookup,
  preferEntryAlert,
  resolveOppositeEntryAlerts,
  ruleIdFromSignalId,
  sidesBlockedByOpenFloats,
  type EntryAlert,
  type RuleBtSnapshot,
} from "../src/lib/alerts/index.ts";
import type { RankedCandidate } from "../src/lib/analysis/types.ts";
import type { RuleId } from "../src/lib/signals/definitions.ts";

function alert(
  partial: Pick<EntryAlert, "id" | "side" | "signalIds" | "strength"> &
    Partial<EntryAlert>,
): EntryAlert {
  return {
    labelJa: partial.side === "long" ? "買い" : "売り",
    title: partial.title ?? partial.id,
    reasons: [],
    entryPrice: 150,
    takeProfit: 151,
    stopLoss: 149,
    risk: 1,
    rewardR: 2,
    atr: null,
    method: "pct",
    at: 1,
    ...partial,
  };
}

function ranked(
  ruleId: RuleId,
  winRate: number,
  totalReturn: number,
  score: number,
): RankedCandidate {
  return {
    id: `${ruleId}-cand`,
    ruleId,
    labelJa: ruleId,
    params: {} as never,
    source: "seed",
    metrics: {
      winRate,
      totalReturn,
      maxDrawdown: 0.1,
      tradeCount: 20,
      profitFactor: 1.2,
    },
    score,
    passed: true,
    failReasons: [],
  };
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

assert(ruleIdFromSignalId("ma-golden") === "ma_cross", "map ma-golden");
assert(ruleIdFromSignalId("ma-death@5m") === "ma_cross", "strip @tf");
assert(ruleIdFromSignalId("rsi-overbought") === "rsi_reversal", "map rsi");

const lookup = buildRuleBtLookup([
  ranked("ma_cross", 0.55, 0.02, 1.0),
  ranked("rsi_reversal", 0.7, 0.01, 0.9),
]);

const buy = alert({
  id: "long:1:ma-golden",
  side: "long",
  signalIds: ["ma-golden"],
  strength: 0.9,
});
const sell = alert({
  id: "short:1:rsi-overbought",
  side: "short",
  signalIds: ["rsi-overbought"],
  strength: 0.95,
});

const buyBt = btSnapshotForAlert(buy, lookup);
const sellBt = btSnapshotForAlert(sell, lookup);
assert(buyBt && Math.abs(buyBt.winRate - 0.55) < 1e-9, "buy BT WR");
assert(sellBt && Math.abs(sellBt.winRate - 0.7) < 1e-9, "sell BT WR");

const winner = preferEntryAlert(buy, sell, {
  btForAlert: (a) => btSnapshotForAlert(a, lookup),
});
assert(winner.side === "short", "higher WR wins despite lower strength");

const wrTieLookup = new Map<RuleId, RuleBtSnapshot>([
  ["ma_cross", { winRate: 0.6, totalReturn: 0.05, score: 1 }],
  ["rsi_reversal", { winRate: 0.6, totalReturn: 0.01, score: 9 }],
]);
const wrTie = preferEntryAlert(buy, sell, {
  btForAlert: (a) => btSnapshotForAlert(a, wrTieLookup),
});
assert(wrTie.side === "long", "same WR → higher return");

const retTieLookup = new Map<RuleId, RuleBtSnapshot>([
  ["ma_cross", { winRate: 0.6, totalReturn: 0.02, score: 1 }],
  ["rsi_reversal", { winRate: 0.6, totalReturn: 0.02, score: 9 }],
]);
const retTie = preferEntryAlert(buy, sell, {
  btForAlert: (a) => btSnapshotForAlert(a, retTieLookup),
});
assert(retTie.side === "short", "same WR+return → higher score");

const resolved = resolveOppositeEntryAlerts([buy, sell], {
  ruleBtLookup: lookup,
});
assert(resolved.length === 1 && resolved[0].side === "short", "resolve one");

const blocked = sidesBlockedByOpenFloats([{ side: "long" }]);
assert(blocked.has("short") && !blocked.has("long"), "float blocks opposite");
const blockedOut = resolveOppositeEntryAlerts([buy, sell], {
  blockedSides: blocked,
  ruleBtLookup: lookup,
});
assert(
  blockedOut.length === 1 && blockedOut[0].side === "long",
  "open long float drops short even if WR higher",
);

console.log("SMOKE_OK opposite-signal-block");
