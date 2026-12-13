/**
 * Quick sanity check for sticky merge / demote-on-fail.
 * Run: npx tsx scripts/verify-merge-auto-promote.ts
 */
import { DEFAULT_RULE_SET } from "../src/lib/signals/definitions";
import { mergeAutoPromote } from "../src/lib/analysis/promote";
import type { RankedCandidate } from "../src/lib/analysis/types";

function cand(
  partial: Partial<RankedCandidate> &
    Pick<RankedCandidate, "id" | "ruleId" | "params" | "passed">,
): RankedCandidate {
  return {
    labelJa: partial.ruleId,
    source: "seed",
    metrics: {
      totalReturn: partial.passed ? 0.02 : -0.01,
      maxDrawdown: 0.05,
      winRate: partial.passed ? 0.6 : 0.3,
      tradeCount: partial.passed ? 20 : 10,
      profitFactor: partial.passed ? 1.5 : 0.5,
    },
    score: partial.passed ? 1 : 0,
    failReasons: partial.passed ? [] : ["fail"],
    ...partial,
  };
}

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

const base = structuredClone(DEFAULT_RULE_SET);
const bb = base.rules.find((r) => r.id === "bb_touch")!;
bb.enabled = true;
const rsi = base.rules.find((r) => r.id === "rsi_reversal")!;
rsi.enabled = true;
const ma = base.rules.find((r) => r.id === "ma_cross")!;
ma.enabled = false;

// 1) Sticky: no ranked evidence → keep enabled
{
  const { next, demotedIds } = mergeAutoPromote(base, []);
  assert(
    next.rules.find((r) => r.id === "bb_touch")!.enabled,
    "bb should stick with empty ranked",
  );
  assert(
    next.rules.find((r) => r.id === "rsi_reversal")!.enabled,
    "rsi should stick with empty ranked",
  );
  assert(demotedIds.length === 0, "no demotes without evidence");
}

// 2) Demote only exact-params fail
{
  const ranked = [
    cand({
      id: "bb-fail",
      ruleId: "bb_touch",
      params: bb.params,
      passed: false,
    }),
  ];
  const { next, demotedIds } = mergeAutoPromote(base, ranked);
  assert(
    !next.rules.find((r) => r.id === "bb_touch")!.enabled,
    "bb should demote on exact fail",
  );
  assert(demotedIds.includes("bb_touch"), "bb in demotedIds");
  assert(
    next.rules.find((r) => r.id === "rsi_reversal")!.enabled,
    "rsi still sticky",
  );
}

// 3) Auto-adopt disabled passer
{
  const ranked = [
    cand({
      id: "ma-pass",
      ruleId: "ma_cross",
      params: { fast: 10, slow: 30 },
      passed: true,
    }),
  ];
  const { next, adoptedIds } = mergeAutoPromote(base, ranked);
  const live = next.rules.find((r) => r.id === "ma_cross")!;
  assert(live.enabled, "ma auto-adopted");
  assert(
    (live.params as { fast: number }).fast === 10,
    "ma params from passer",
  );
  assert(adoptedIds.includes("ma_cross"), "ma in adoptedIds");
  assert(
    next.rules.find((r) => r.id === "bb_touch")!.enabled,
    "bb still sticky while adopting ma",
  );
}

// 4) Suggested-style wipe must NOT happen: failing unrelated + passers
{
  const ranked = [
    cand({
      id: "ema-pass",
      ruleId: "ema_cross",
      params: { fast: 5, slow: 20 },
      passed: true,
    }),
  ];
  const { next } = mergeAutoPromote(base, ranked);
  assert(
    next.rules.find((r) => r.id === "bb_touch")!.enabled,
    "user bb not wiped by unrelated auto-adopt",
  );
  assert(
    next.rules.find((r) => r.id === "ema_cross")!.enabled,
    "ema adopted",
  );
}

console.log("verify-merge-auto-promote: ok");
