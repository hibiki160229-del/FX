/**
 * Quick sanity check for sticky merge / demote-on-fail.
 * Run: npx tsx scripts/verify-merge-auto-promote.ts
 */
import { DEFAULT_RULE_SET } from "../src/lib/signals/definitions";
import {
  augmentRankedWithDeskLive,
  defaultCandidateSelection,
  displayRankedCandidates,
  hydrateCandidateSelection,
  isCandidateChecked,
  isLiveCandidate,
  matchingLiveCandidateIds,
  mergeAutoPromote,
  mergePreferLocalStickies,
  selectAllAdopted,
  topDisplayedWinners,
} from "../src/lib/analysis/promote";
import {
  promoteCandidates,
  unionSelectionWithAdopted,
} from "../src/lib/analysis/storage";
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

// 5) UI selection reflects sticky live rules, not only top-5 passers
{
  const ranked = [
    cand({
      id: "bb-live",
      ruleId: "bb_touch",
      params: bb.params,
      passed: true,
      score: 0.5,
    }),
    cand({
      id: "rsi-other",
      ruleId: "rsi_reversal",
      params: { period: 7, oversold: 20, overbought: 80 },
      passed: true,
      score: 0.9,
    }),
    cand({
      id: "ma-pass",
      ruleId: "ma_cross",
      params: { fast: 10, slow: 30 },
      passed: true,
      score: 0.8,
    }),
  ];
  // Live: bb enabled with exact params; rsi enabled but different params
  assert(isLiveCandidate(ranked[0]!, base), "bb candidate is live");
  assert(!isLiveCandidate(ranked[1]!, base), "other rsi params not live");
  const liveIds = matchingLiveCandidateIds(ranked, base);
  assert(liveIds.has("bb-live"), "bb-live in matching set");
  assert(!liveIds.has("rsi-other"), "mismatched rsi params excluded");
  const sel = defaultCandidateSelection(ranked, base);
  assert(sel.has("bb-live"), "default selection keeps sticky live");
  assert(!sel.has("ma-pass"), "does not fall back to top passers when live hits exist");
}

// 6) 「選択した候補を採用」enables checked winners; leaves other stickies
{
  const ranked = [
    cand({
      id: "ma-pass",
      ruleId: "ma_cross",
      params: { fast: 10, slow: 30 },
      passed: true,
      score: 0.8,
    }),
  ];
  const next = promoteCandidates(base, ranked, ranked);
  assert(
    next.rules.find((r) => r.id === "ma_cross")!.enabled,
    "checked ma adopted",
  );
  assert(
    (next.rules.find((r) => r.id === "ma_cross")!.params as { fast: number })
      .fast === 10,
    "ma params from selected candidate",
  );
  assert(
    next.rules.find((r) => r.id === "bb_touch")!.enabled,
    "existing bb sticky kept when adopting ma",
  );
  assert(
    next.rules.find((r) => r.id === "rsi_reversal")!.enabled,
    "existing rsi sticky kept when adopting ma",
  );
}

// 7) Display list pins live matches so adopt checkboxes stay visible
{
  const liveRow = cand({
    id: "bb-live",
    ruleId: "bb_touch",
    params: bb.params,
    passed: true,
    score: 0.1,
  });
  const ranked = [
    cand({
      id: "ma-top",
      ruleId: "ma_cross",
      params: { fast: 10, slow: 30 },
      passed: true,
      score: 0.99,
    }),
    cand({
      id: "ema-top",
      ruleId: "ema_cross",
      params: { fast: 5, slow: 20 },
      passed: true,
      score: 0.98,
    }),
    cand({
      id: "macd-top",
      ruleId: "macd_hist_flip",
      params: { fast: 12, slow: 26, signal: 9 },
      passed: true,
      score: 0.97,
    }),
    // many high scorers would push bb out of top-3 without pinning
    liveRow,
  ];
  const shown = displayRankedCandidates(ranked, base, 3);
  assert(shown.some((r) => r.id === "bb-live"), "live bb pinned into display window");
  assert(shown[0]!.id === "bb-live", "live row sorted ahead of higher-score non-live");
}

// 8) Delayed asOf reseed must not invent top-5 when stickies exist; desk-live
// fills the selection instead — and isLive keeps rows checked.
{
  const stickyOnly = structuredClone(base);
  // Enable a rule whose exact params are NOT in ranked
  const bounce = stickyOnly.rules.find((r) => r.id === "ma_bounce")!;
  bounce.enabled = true;
  const ranked = [
    cand({
      id: "ma-other",
      ruleId: "ma_cross",
      params: { fast: 10, slow: 30 },
      passed: true,
      score: 0.9,
    }),
  ];
  const sel = defaultCandidateSelection(ranked, stickyOnly);
  assert(
    [...sel].every((id) => id.startsWith("desk-live:")),
    "sticky-only selection is desk-live, not unrelated top-5",
  );
  assert(!sel.has("ma-other"), "no top-5 fallback while stickies enabled");
  const liveRow = cand({
    id: "bounce-live",
    ruleId: "ma_bounce",
    params: bounce.params,
    passed: true,
    score: 0.2,
  });
  assert(
    isCandidateChecked(liveRow, stickyOnly, new Set()),
    "live row stays checked even with empty selected set",
  );
  assert(
    !isCandidateChecked(ranked[0]!, stickyOnly, new Set()),
    "non-live non-selected stays unchecked",
  );
}

// 9) Reload: stickies missing from cached ranked still appear checked
{
  const sticky = structuredClone(base);
  const bounce = sticky.rules.find((r) => r.id === "ma_bounce")!;
  bounce.enabled = true;
  const ranked = [
    cand({
      id: "ma-only",
      ruleId: "ma_cross",
      params: { fast: 10, slow: 30 },
      passed: true,
      score: 0.9,
    }),
  ];
  const pool = augmentRankedWithDeskLive(ranked, sticky);
  assert(
    pool.some((r) => r.id.startsWith("desk-live:ma_bounce:")),
    "desk-live placeholder injected for missing sticky",
  );
  const sel = defaultCandidateSelection(ranked, sticky);
  assert(
    [...sel].some((id) => id.startsWith("desk-live:ma_bounce:")),
    "reload selection includes desk-live sticky id",
  );
  const shown = displayRankedCandidates(ranked, sticky, 5);
  const bounceRow = shown.find((r) => r.ruleId === "ma_bounce");
  assert(bounceRow != null, "bounce sticky visible after reload");
  assert(
    isCandidateChecked(bounceRow!, sticky, sel),
    "bounce sticky checked after reload",
  );
}

// 10) Reload race: thinner server pack must not drop local stickies; select all
{
  const local = structuredClone(base);
  const ma = local.rules.find((r) => r.id === "ma_cross")!;
  ma.enabled = true;
  ma.params = { fast: 10, slow: 30 };
  const server = structuredClone(DEFAULT_RULE_SET); // thinner — ma off
  const merged = mergePreferLocalStickies(local, server);
  assert(
    merged.rules.find((r) => r.id === "ma_cross")!.enabled,
    "local ma sticky kept over thinner server pack",
  );
  assert(
    (merged.rules.find((r) => r.id === "ma_cross")!.params as { fast: number })
      .fast === 10,
    "local ma params kept",
  );
  const all = selectAllAdopted([], merged);
  assert(
    [...all].some((id) => id.includes("ma_cross")),
    "selectAllAdopted checks every sticky even with empty ranked",
  );
}

// 11) FX-135: poll/reload must not wipe non-sticky checks (replace-only bug)
{
  const ranked = [
    cand({
      id: "bb-live",
      ruleId: "bb_touch",
      params: bb.params,
      passed: true,
      score: 1,
    }),
    cand({
      id: "bb-seed-7",
      ruleId: "bb_touch",
      // Different params from live sticky — not 採用中, only user-checked.
      params: { period: 18, mult: 2.2 },
      passed: true,
      score: 0.7,
      source: "seed",
    }),
    cand({
      id: "bb-search-12",
      ruleId: "bb_touch",
      params: { period: 24, mult: 1.8 },
      passed: true,
      score: 0.65,
      source: "search",
    }),
  ];
  const persisted = new Set(["bb-seed-7", "bb-search-12", "gone-old-id"]);
  // Bug #100 shape: replace with only stickies → seed/search always unchecked.
  const replaced = selectAllAdopted(ranked, base);
  assert(replaced.has("bb-live"), "replace path keeps sticky");
  assert(!replaced.has("bb-seed-7"), "replace path drops seed (the bug)");
  assert(!replaced.has("bb-search-12"), "replace path drops search (the bug)");

  const hydrated = hydrateCandidateSelection(ranked, base, persisted);
  assert(hydrated.has("bb-live"), "hydrate unions sticky");
  assert(hydrated.has("bb-seed-7"), "hydrate keeps persisted seed check");
  assert(hydrated.has("bb-search-12"), "hydrate keeps persisted search check");
  assert(!hydrated.has("gone-old-id"), "hydrate drops ids left the pool");

  // Empty persisted: still checks visible 通過 (not stickies-only).
  const fresh = hydrateCandidateSelection(ranked, base, new Set());
  assert(fresh.has("bb-live"), "fresh hydrate includes sticky");
  assert(fresh.has("bb-seed-7"), "fresh hydrate checks visible seed 通過");
  assert(fresh.has("bb-search-12"), "fresh hydrate checks visible search 通過");

  const unioned = unionSelectionWithAdopted(
    new Set(["bb-seed-7"]),
    selectAllAdopted(ranked, base),
  );
  assert(unioned.has("bb-seed-7"), "union keeps prior non-sticky");
  assert(unioned.has("bb-live"), "union adds sticky");
  assert(
    !unioned.has("bb-search-12"),
    "same-asOf union does not re-add unchecked passers",
  );
}

// 12) FX-137: topDisplayedWinners feeds adopt-all (best per ruleId on promote)
{
  const ranked = [
    cand({
      id: "bb-a",
      ruleId: "bb_touch",
      params: { period: 20, mult: 2 },
      passed: true,
      score: 0.9,
    }),
    cand({
      id: "bb-b",
      ruleId: "bb_touch",
      params: { period: 14, mult: 2 },
      passed: true,
      score: 0.8,
    }),
    cand({
      id: "rsi-a",
      ruleId: "rsi_reversal",
      params: { period: 14, oversold: 30, overbought: 70 },
      passed: true,
      score: 0.7,
    }),
    cand({
      id: "fail-x",
      ruleId: "ma_cross",
      params: { fast: 10, slow: 30 },
      passed: false,
      score: 0.1,
    }),
  ];
  const empty = structuredClone(DEFAULT_RULE_SET);
  for (const r of empty.rules) r.enabled = false;
  const winners = topDisplayedWinners(ranked, empty, 12);
  assert(winners.some((w) => w.id === "bb-a"), "top includes high bb");
  assert(winners.some((w) => w.id === "rsi-a"), "top includes rsi passer");
  assert(!winners.some((w) => w.id === "fail-x"), "fails excluded from adopt");
  const next = promoteCandidates(empty, winners, ranked);
  assert(
    next.rules.find((r) => r.id === "bb_touch")!.enabled,
    "bb adopted from top display",
  );
  assert(
    (next.rules.find((r) => r.id === "bb_touch")!.params as { period: number })
      .period === 20,
    "best-score bb params kept when adopting all displayed",
  );
  assert(
    next.rules.find((r) => r.id === "rsi_reversal")!.enabled,
    "rsi adopted from top display",
  );
}

console.log("verify-merge-auto-promote: ok");
