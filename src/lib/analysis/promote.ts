import type { RuleId, SignalRuleSet } from "@/lib/signals";
import type { RankedCandidate } from "./types";

function paramsKey(ruleId: RuleId, params: unknown): string {
  return `${ruleId}:${JSON.stringify(params)}`;
}

const DESK_LIVE_PREFIX = "desk-live:";

/** Placeholder row for an enabled desk rule missing from the ranked list. */
export function deskLivePlaceholder(
  rule: SignalRuleSet["rules"][number],
): RankedCandidate {
  return {
    id: `${DESK_LIVE_PREFIX}${rule.id}:${JSON.stringify(rule.params)}`,
    ruleId: rule.id,
    labelJa: rule.labelJa,
    params: rule.params as never,
    source: "seed",
    note: "採用中（デスク）",
    metrics: {
      totalReturn: 0,
      maxDrawdown: 0,
      winRate: 0,
      tradeCount: 0,
      profitFactor: 0,
    },
    score: Number.POSITIVE_INFINITY,
    passed: true,
    failReasons: [],
  };
}

/**
 * Ensure every enabled sticky appears in the candidate pool (reload / slim
 * localStorage ranked often omit exact live params → checks looked cleared).
 */
export function augmentRankedWithDeskLive(
  ranked: RankedCandidate[],
  ruleSet: SignalRuleSet,
): RankedCandidate[] {
  const covered = new Set<RuleId>();
  for (const c of ranked) {
    const rule = ruleSet.rules.find((r) => r.id === c.ruleId);
    if (
      rule?.enabled &&
      JSON.stringify(rule.params) === JSON.stringify(c.params)
    ) {
      covered.add(c.ruleId);
    }
  }
  const missing = ruleSet.rules
    .filter((r) => r.enabled && !covered.has(r.id))
    .map(deskLivePlaceholder);
  return missing.length === 0 ? ranked : [...missing, ...ranked];
}

/** Candidate ids whose ruleId+params match an enabled live desk rule. */
export function matchingLiveCandidateIds(
  ranked: RankedCandidate[],
  ruleSet: SignalRuleSet,
): Set<string> {
  const pool = augmentRankedWithDeskLive(ranked, ruleSet);
  const live = new Map(
    ruleSet.rules
      .filter((r) => r.enabled)
      .map((r) => [r.id, JSON.stringify(r.params)] as const),
  );
  const ids = new Set<string>();
  for (const c of pool) {
    const paramsJson = live.get(c.ruleId);
    if (paramsJson != null && JSON.stringify(c.params) === paramsJson) {
      ids.add(c.id);
    }
  }
  return ids;
}

/**
 * Checkbox defaults: prefer currently adopted (live) candidates so the list
 * reflects sticky/activeRuleSet. Fall back to top floor-passers only when
 * nothing is enabled yet — never replace stickies with an unrelated top-5
 * (that made checks look cleared after the next analysis asOf).
 */
export function defaultCandidateSelection(
  ranked: RankedCandidate[],
  ruleSet: SignalRuleSet,
): Set<string> {
  const live = matchingLiveCandidateIds(ranked, ruleSet);
  if (live.size > 0) return live;
  if (ruleSet.rules.some((r) => r.enabled)) return live;
  return new Set(
    ranked.filter((r) => r.passed).slice(0, 5).map((r) => r.id),
  );
}

/** True when this row should show as checked: live sticky or adopt queue. */
export function isCandidateChecked(
  candidate: RankedCandidate,
  ruleSet: SignalRuleSet,
  selected: Set<string>,
): boolean {
  return selected.has(candidate.id) || isLiveCandidate(candidate, ruleSet);
}

/**
 * 「そっちで全部チェック入れて」— every enabled sticky gets a selected id
 * (desk-live placeholders included). Use on hydrate / reload / after adopt.
 */
export function selectAllAdopted(
  ranked: RankedCandidate[],
  ruleSet: SignalRuleSet,
): Set<string> {
  return matchingLiveCandidateIds(ranked, ruleSet);
}

/**
 * Mount / new-asOf selection: keep persisted checks still in the pool, union
 * every adopted sticky, and check every visible 通過 row. Stickies-only replace
 * left seed/explore passers「ずっとはずれてる」(FX-135 / #100).
 * Same-asOf polls should only `unionSelectionWithAdopted` so user unchecks stick.
 */
export function hydrateCandidateSelection(
  ranked: RankedCandidate[],
  ruleSet: SignalRuleSet,
  persisted: Set<string>,
): Set<string> {
  const pool = augmentRankedWithDeskLive(ranked, ruleSet);
  const poolIds = new Set(pool.map((r) => r.id));
  const next = new Set<string>();
  for (const id of persisted) {
    if (poolIds.has(id)) next.add(id);
  }
  for (const id of selectAllAdopted(ranked, ruleSet)) next.add(id);
  for (const r of displayRankedCandidates(ranked, ruleSet, 12)) {
    if (r.passed) next.add(r.id);
  }
  return next;
}

/**
 * 「表示中をすべて採用」— winners are the visible top-N rows (passed or already
 * live). Same ruleId still collapses to the best score (desk has one params
 * slot per rule).
 */
export function topDisplayedWinners(
  ranked: RankedCandidate[],
  ruleSet: SignalRuleSet,
  limit = 12,
): RankedCandidate[] {
  return displayRankedCandidates(ranked, ruleSet, limit).filter(
    (r) => r.passed || isLiveCandidate(r, ruleSet),
  );
}

/**
 * Status packs must not wipe desk stickies the browser still holds (common
 * after hard reload when PUT and status race, or durable hydrate lags).
 * Re-apply any locally enabled rule the server disabled or param-mismatched.
 */
export function mergePreferLocalStickies(
  local: SignalRuleSet,
  server: SignalRuleSet,
): SignalRuleSet {
  const localById = new Map(local.rules.map((r) => [r.id, r] as const));
  return {
    version: 1,
    pair: "USD/JPY",
    rules: server.rules.map((sr) => {
      const lr = localById.get(sr.id);
      if (!lr?.enabled) return sr;
      if (
        !sr.enabled ||
        JSON.stringify(sr.params) !== JSON.stringify(lr.params)
      ) {
        return {
          ...sr,
          enabled: true,
          params: lr.params as never,
        };
      }
      return sr;
    }),
  };
}

export function isLiveCandidate(
  candidate: RankedCandidate,
  ruleSet: SignalRuleSet,
): boolean {
  const rule = ruleSet.rules.find((r) => r.id === candidate.ruleId);
  if (!rule?.enabled) return false;
  return JSON.stringify(rule.params) === JSON.stringify(candidate.params);
}

/**
 * Ranked rows for the adopt UI: inject missing desk stickies, then pin live
 * matches first so「採用中」and checkboxes survive reload and asOf reseeds.
 * Prefer non-`live-active:` / non-`desk-live:` ids when params collide so the
 * row id matches what the user checked from seeds/search.
 */
export function displayRankedCandidates(
  ranked: RankedCandidate[],
  ruleSet: SignalRuleSet,
  limit = 12,
): RankedCandidate[] {
  const pool = augmentRankedWithDeskLive(ranked, ruleSet);
  const liveIds = matchingLiveCandidateIds(pool, ruleSet);
  const head: RankedCandidate[] = [];
  const tail: RankedCandidate[] = [];
  for (const r of pool) {
    if (liveIds.has(r.id) || isLiveCandidate(r, ruleSet)) head.push(r);
    else tail.push(r);
  }
  head.sort((a, b) => {
    const pref = (id: string) =>
      id.startsWith("live-active:") || id.startsWith(DESK_LIVE_PREFIX) ? 1 : 0;
    return pref(a.id) - pref(b.id);
  });
  const seenParams = new Set<string>();
  const out: RankedCandidate[] = [];
  for (const r of [...head, ...tail]) {
    const key = `${r.ruleId}:${JSON.stringify(r.params)}`;
    if (seenParams.has(key)) continue;
    seenParams.add(key);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Merge always-on BT results into the live rule set without wiping stickies.
 *
 * - Auto-adopt: enable disabled rules when a candidate for that id passed floors.
 * - Sticky: keep currently-enabled rules (and their params) unless this run
 *   re-tested the exact live params and they failed floors → demote.
 * - If live params failed but another param set for the same id passed, swap
 *   to that passer instead of leaving the slot empty.
 */
export function mergeAutoPromote(
  current: SignalRuleSet,
  ranked: RankedCandidate[],
): {
  next: SignalRuleSet;
  promotedCount: number;
  demotedIds: RuleId[];
  adoptedIds: RuleId[];
} {
  const bestPass = new Map<RuleId, RankedCandidate>();
  for (const r of ranked) {
    if (!r.passed) continue;
    const prev = bestPass.get(r.ruleId);
    if (!prev || r.score > prev.score) bestPass.set(r.ruleId, r);
  }

  const byExact = new Map<string, RankedCandidate>();
  for (const r of ranked) {
    const key = paramsKey(r.ruleId, r.params);
    const prev = byExact.get(key);
    if (!prev || r.score > prev.score) byExact.set(key, r);
  }

  const demotedIds: RuleId[] = [];
  const adoptedIds: RuleId[] = [];

  const rules = current.rules.map((rule) => {
    const win = bestPass.get(rule.id);
    const evidence = byExact.get(paramsKey(rule.id, rule.params));

    if (rule.enabled) {
      if (evidence && !evidence.passed) {
        if (win) {
          adoptedIds.push(rule.id);
          return {
            ...rule,
            enabled: true,
            params: win.params as never,
          };
        }
        demotedIds.push(rule.id);
        return { ...rule, enabled: false };
      }
      // Stick until fail evidence (or user turns it off).
      return rule;
    }

    if (win) {
      adoptedIds.push(rule.id);
      return {
        ...rule,
        enabled: true,
        params: win.params as never,
      };
    }
    return rule;
  });

  const next: SignalRuleSet = {
    version: 1,
    pair: "USD/JPY",
    rules,
  };

  return {
    next,
    promotedCount: rules.filter((r) => r.enabled).length,
    demotedIds,
    adoptedIds,
  };
}

/** Inject currently-enabled live rules so each cycle can demote on fail. */
export function activeRuleCandidates(
  active: SignalRuleSet | null | undefined,
): {
  id: string;
  ruleId: RuleId;
  labelJa: string;
  params: SignalRuleSet["rules"][number]["params"];
  source: "seed";
  note: string;
}[] {
  if (!active) return [];
  return active.rules
    .filter((r) => r.enabled)
    .map((r) => ({
      id: `live-active:${r.id}:${JSON.stringify(r.params)}`,
      ruleId: r.id,
      labelJa: r.labelJa,
      params: r.params,
      source: "seed" as const,
      note: "live-active re-BT",
    }));
}
