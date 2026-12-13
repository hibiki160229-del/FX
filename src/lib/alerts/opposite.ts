import type { RankedCandidate } from "@/lib/analysis/types";
import type { RuleId, SignalRuleSet } from "@/lib/signals";
import { ruleIdFromSignalId } from "./signal-rule-map";
import type { EntryAlert, EntrySide } from "./types";

export type OpenFloatSideRow = {
  side: "long" | "short" | "buy" | "sell";
};

/** BT snapshot used when buy and sell would fire together. */
export type RuleBtSnapshot = {
  winRate: number;
  totalReturn: number;
  score: number;
};

function normalizeSide(
  side: OpenFloatSideRow["side"] | EntrySide,
): EntrySide {
  return side === "buy" || side === "long" ? "long" : "short";
}

function oppositeOf(side: EntrySide): EntrySide {
  return side === "long" ? "short" : "long";
}

/**
 * Sides that must not fire while an open float (シグナル仮損益) of the
 * other direction is still live — same-time buy+sell leaves one side losing.
 */
export function sidesBlockedByOpenFloats(
  open: readonly OpenFloatSideRow[],
): Set<EntrySide> {
  const blocked = new Set<EntrySide>();
  for (const row of open) {
    blocked.add(oppositeOf(normalizeSide(row.side)));
  }
  return blocked;
}

function betterBt(a: RuleBtSnapshot, b: RuleBtSnapshot): number {
  if (a.winRate !== b.winRate) return a.winRate > b.winRate ? 1 : -1;
  if (a.totalReturn !== b.totalReturn) {
    return a.totalReturn > b.totalReturn ? 1 : -1;
  }
  if (a.score !== b.score) return a.score > b.score ? 1 : -1;
  return 0;
}

/**
 * Best BT metrics per RuleId from the latest analysis ranking.
 * Prefer exact live params match when `ruleSet` is provided; otherwise
 * keep the stronger BT row (WR → return → score).
 */
export function buildRuleBtLookup(
  ranked: readonly RankedCandidate[],
  ruleSet?: SignalRuleSet,
): Map<RuleId, RuleBtSnapshot> {
  const liveParams = new Map<RuleId, string>();
  if (ruleSet) {
    for (const r of ruleSet.rules) {
      if (r.enabled) liveParams.set(r.id, JSON.stringify(r.params));
    }
  }

  type Row = { snap: RuleBtSnapshot; exactLive: boolean };
  const map = new Map<RuleId, Row>();

  for (const c of ranked) {
    const snap: RuleBtSnapshot = {
      winRate: c.metrics.winRate,
      totalReturn: c.metrics.totalReturn,
      score: c.score,
    };
    const liveJson = liveParams.get(c.ruleId);
    const exactLive =
      liveJson != null && JSON.stringify(c.params) === liveJson;
    const prev = map.get(c.ruleId);
    if (!prev) {
      map.set(c.ruleId, { snap, exactLive });
      continue;
    }
    if (exactLive && !prev.exactLive) {
      map.set(c.ruleId, { snap, exactLive });
      continue;
    }
    if (exactLive === prev.exactLive && betterBt(snap, prev.snap) > 0) {
      map.set(c.ruleId, { snap, exactLive });
    }
  }

  const out = new Map<RuleId, RuleBtSnapshot>();
  for (const [id, row] of map) out.set(id, row.snap);
  return out;
}

/** Best BT among an alert's contributing firing rules (WR → return → score). */
export function btSnapshotForAlert(
  alert: EntryAlert,
  lookup: ReadonlyMap<RuleId, RuleBtSnapshot>,
): RuleBtSnapshot | null {
  let best: RuleBtSnapshot | null = null;
  for (const sid of alert.signalIds) {
    const ruleId = ruleIdFromSignalId(sid);
    if (!ruleId) continue;
    const snap = lookup.get(ruleId);
    if (!snap) continue;
    if (!best || betterBt(snap, best) > 0) best = snap;
  }
  return best;
}

export type PreferEntryAlertOpts = {
  btForAlert?: (alert: EntryAlert) => RuleBtSnapshot | null;
  /** Lower = earlier sticky / desk-fire preference (fallback only). */
  stickyRank?: (alert: EntryAlert) => number;
};

/**
 * Winner when buy and sell would fire together.
 * 1) Higher BT win rate on the firing rule
 * 2) Higher BT total return
 * 3) Higher composite score
 * 4) Fallback: strength, then sticky order, then first-seen
 */
export function preferEntryAlert(
  a: EntryAlert,
  b: EntryAlert,
  opts?: PreferEntryAlertOpts | ((alert: EntryAlert) => number),
): EntryAlert {
  // Back-compat: third arg was stickyRank function.
  const normalized: PreferEntryAlertOpts =
    typeof opts === "function" ? { stickyRank: opts } : (opts ?? {});

  const ba = normalized.btForAlert?.(a) ?? null;
  const bb = normalized.btForAlert?.(b) ?? null;
  if (ba && bb) {
    const cmp = betterBt(ba, bb);
    if (cmp > 0) return a;
    if (cmp < 0) return b;
  } else if (ba && !bb) {
    return a;
  } else if (!ba && bb) {
    return b;
  }

  if (a.strength !== b.strength) {
    return a.strength > b.strength ? a : b;
  }
  if (normalized.stickyRank) {
    const ra = normalized.stickyRank(a);
    const rb = normalized.stickyRank(b);
    if (ra !== rb) return ra < rb ? a : b;
  }
  return a;
}

/**
 * Collapse a same-tick / merged alert list so opposite sides never coexist.
 * Keeps all same-direction alerts of the winning side (multi-TF confluence OK).
 * Optional `blockedSides` drops anything opposite an open float first.
 */
export function resolveOppositeEntryAlerts(
  alerts: readonly EntryAlert[],
  opts?: {
    blockedSides?: ReadonlySet<EntrySide>;
    stickyRank?: (alert: EntryAlert) => number;
    btForAlert?: (alert: EntryAlert) => RuleBtSnapshot | null;
    /** Convenience: ranked BT table used when `btForAlert` omitted. */
    ruleBtLookup?: ReadonlyMap<RuleId, RuleBtSnapshot>;
  },
): EntryAlert[] {
  if (alerts.length === 0) return [];

  const blocked = opts?.blockedSides;
  const filtered =
    blocked && blocked.size > 0
      ? alerts.filter((a) => !blocked.has(a.side))
      : [...alerts];
  if (filtered.length === 0) return [];

  const btForAlert =
    opts?.btForAlert ??
    (opts?.ruleBtLookup
      ? (alert: EntryAlert) => btSnapshotForAlert(alert, opts.ruleBtLookup!)
      : undefined);
  const preferOpts: PreferEntryAlertOpts = {
    btForAlert,
    stickyRank: opts?.stickyRank,
  };

  const longs = filtered.filter((a) => a.side === "long");
  const shorts = filtered.filter((a) => a.side === "short");
  if (longs.length === 0) return shorts;
  if (shorts.length === 0) return longs;

  const bestLong = longs.reduce((w, a) => preferEntryAlert(w, a, preferOpts));
  const bestShort = shorts.reduce((w, a) =>
    preferEntryAlert(w, a, preferOpts),
  );
  const winner = preferEntryAlert(bestLong, bestShort, preferOpts);
  return filtered.filter((a) => a.side === winner.side);
}

/** Sticky rank from hint emission order (rule-set / sticky order). */
export function stickyRankFromHintOrder(
  hintIdsInOrder: readonly string[],
): (alert: EntryAlert) => number {
  const index = new Map(hintIdsInOrder.map((id, i) => [id, i]));
  return (alert) => {
    let best = Number.POSITIVE_INFINITY;
    for (const id of alert.signalIds) {
      const at = index.get(id);
      if (at != null && at < best) best = at;
    }
    return best;
  };
}
