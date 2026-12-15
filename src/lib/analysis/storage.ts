import {
  DEFAULT_RULE_SET,
  type RuleId,
  type SignalRuleSet,
} from "@/lib/signals";
import type { AnalysisRunResult, RankedCandidate } from "./types";

const RULE_KEY = "enmyaku.signals.v1";
const ANALYSIS_KEY = "enmyaku.analysis.last.v1";
/** Persisted adopt-queue checkbox ids (survives hard reload). */
const SELECTED_KEY = "enmyaku.analysis.selected.v1";

export function isRuleSet(v: unknown): v is SignalRuleSet {
  if (!v || typeof v !== "object") return false;
  const o = v as SignalRuleSet;
  return (
    o.version === 1 &&
    o.pair === "USD/JPY" &&
    Array.isArray(o.rules) &&
    o.rules.every(
      (r) =>
        typeof r.id === "string" &&
        typeof r.labelJa === "string" &&
        typeof r.enabled === "boolean" &&
        r.params != null,
    )
  );
}

export function loadSignalRuleSet(): SignalRuleSet {
  if (typeof window === "undefined") return DEFAULT_RULE_SET;
  try {
    const raw = window.localStorage.getItem(RULE_KEY);
    if (!raw) return DEFAULT_RULE_SET;
    const parsed = JSON.parse(raw) as unknown;
    if (!isRuleSet(parsed)) return DEFAULT_RULE_SET;
    return parsed;
  } catch {
    return DEFAULT_RULE_SET;
  }
}

export function saveSignalRuleSet(set: SignalRuleSet) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(RULE_KEY, JSON.stringify(set));
}

export function resetSignalRuleSet(): SignalRuleSet {
  saveSignalRuleSet(DEFAULT_RULE_SET);
  return DEFAULT_RULE_SET;
}

/**
 * Apply「選択した候補を採用」— enable selected winners (best score per ruleId).
 * Does not disable unchecked stickies; demote stays with always-on fail evidence
 * or an explicit pack re-apply. Scope arg kept for call-site clarity / future UX.
 */
export function promoteCandidates(
  current: SignalRuleSet,
  winners: RankedCandidate[],
  rankedScope?: RankedCandidate[],
): SignalRuleSet {
  void rankedScope;
  const byId = new Map<RuleId, RankedCandidate>();
  for (const w of winners) {
    const prev = byId.get(w.ruleId);
    if (!prev || w.score > prev.score) byId.set(w.ruleId, w);
  }

  return {
    version: 1,
    pair: "USD/JPY",
    rules: current.rules.map((rule) => {
      const win = byId.get(rule.id);
      if (!win) return rule;
      return {
        ...rule,
        enabled: true,
        params: win.params as never,
      };
    }),
  };
}

/** Promote the pipeline's suggested pack (one best per rule id). */
export function promoteSuggested(suggested: SignalRuleSet): SignalRuleSet {
  saveSignalRuleSet(suggested);
  return suggested;
}

export function saveLastAnalysis(result: AnalysisRunResult) {
  if (typeof window === "undefined") return;
  try {
    // Persist a slim copy (top 30) to avoid huge localStorage.
    const slim: AnalysisRunResult = {
      ...result,
      ranked: result.ranked.slice(0, 30),
    };
    window.localStorage.setItem(ANALYSIS_KEY, JSON.stringify(slim));
  } catch {
    // quota — ignore
  }
}

export function loadLastAnalysis(): AnalysisRunResult | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ANALYSIS_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AnalysisRunResult;
  } catch {
    return null;
  }
}

export function loadSelectedCandidateIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(SELECTED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((id): id is string => typeof id === "string" && id.length > 0),
    );
  } catch {
    return new Set();
  }
}

export function saveSelectedCandidateIds(ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SELECTED_KEY, JSON.stringify([...ids]));
  } catch {
    // quota — ignore
  }
}

/** Union adopted stickies into a selection; never drop other checked ids. */
export function unionSelectionWithAdopted(
  current: Set<string>,
  adopted: Set<string>,
): Set<string> {
  if (adopted.size === 0) return current;
  const next = new Set(current);
  let changed = false;
  for (const id of adopted) {
    if (!next.has(id)) {
      next.add(id);
      changed = true;
    }
  }
  return changed ? next : current;
}
