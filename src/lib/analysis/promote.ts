import type { RuleId, SignalRuleSet } from "@/lib/signals";
import type { RankedCandidate } from "./types";

function paramsKey(ruleId: RuleId, params: unknown): string {
  return `${ruleId}:${JSON.stringify(params)}`;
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
