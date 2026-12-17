import { isUsableMark } from "@/lib/paper/zones";
import type {
  FloatingPnlState,
  FloatingPositionRow,
  FloatingSignalRow,
} from "@/lib/push/floating-pnl-store";
import { FLOATING_SIGNAL_SOFT_CAP } from "@/lib/pnl/floating-carry";

function mergeByKey<T extends { key: string }>(
  prev: T[],
  incoming: T[],
  cap: number,
  dropKeys?: ReadonlySet<string> | null,
): T[] {
  const map = new Map<string, T>();
  for (const row of prev) {
    if (dropKeys?.has(row.key)) continue;
    map.set(row.key, row);
  }
  for (const row of incoming) {
    if (dropKeys?.has(row.key)) continue;
    map.set(row.key, row);
  }
  return [...map.values()]
    .sort((a, b) => {
      const aw = "when" in a ? Number((a as { when: number }).when) : 0;
      const bw = "when" in b ? Number((b as { when: number }).when) : 0;
      return bw - aw;
    })
    .slice(0, cap);
}

export type AdoptFloatingOpts = {
  /**
   * Keys already sticky-frozen into 固定仮損益. Anti-shrink union must not
   * keep these as open floats after a confirmed freeze (mark pullback used
   * to resurrect them via prev-only keys).
   */
  fixedKeys?: ReadonlySet<string> | null;
};

/**
 * Adopt a server floating / open-MTM snapshot into desk state.
 *
 * Empty *or thinner* server payloads must not wipe richer in-memory open
 * rows — cold keepalive / notice-cap rebuilds often return a usable mark
 * with a subset of signals, which made シグナル仮損益 shrink then refill.
 * Union by key (incoming wins on overlap); refresh mark from the newer
 * snapshot when both exist. Rows in `fixedKeys` are pruned.
 */
export function adoptFloatingPnlState(
  prev: FloatingPnlState | null,
  incoming: FloatingPnlState | null | undefined,
  opts?: AdoptFloatingOpts,
): FloatingPnlState | null {
  const dropKeys = opts?.fixedKeys ?? null;
  if (!incoming || !isUsableMark(incoming.mark)) {
    if (!prev) return prev;
    if (!dropKeys || dropKeys.size === 0) return prev;
    return {
      ...prev,
      signals: prev.signals.filter((s) => !dropKeys.has(s.key)),
      positions: prev.positions.filter((p) => !dropKeys.has(p.key)),
    };
  }
  if (!prev) {
    if (!dropKeys || dropKeys.size === 0) return incoming;
    return {
      ...incoming,
      signals: incoming.signals.filter((s) => !dropKeys.has(s.key)),
      positions: incoming.positions.filter((p) => !dropKeys.has(p.key)),
    };
  }

  const incomingSignals: FloatingSignalRow[] = Array.isArray(incoming.signals)
    ? incoming.signals
    : [];
  const prevSignals: FloatingSignalRow[] = Array.isArray(prev.signals)
    ? prev.signals
    : [];
  const incomingPositions: FloatingPositionRow[] = Array.isArray(
    incoming.positions,
  )
    ? incoming.positions
    : [];
  const prevPositions: FloatingPositionRow[] = Array.isArray(prev.positions)
    ? prev.positions
    : [];

  const markNewer = incoming.updatedAt >= prev.updatedAt;
  return {
    mark: markNewer ? incoming.mark : prev.mark,
    updatedAt: Math.max(incoming.updatedAt, prev.updatedAt),
    signals: mergeByKey(
      prevSignals,
      incomingSignals,
      FLOATING_SIGNAL_SOFT_CAP,
      dropKeys,
    ),
    positions: mergeByKey(
      prevPositions,
      incomingPositions,
      FLOATING_SIGNAL_SOFT_CAP,
      dropKeys,
    ),
  };
}

/**
 * Mark-only shell when floatingPnl was omitted but serverMark is usable.
 * Preserves prior open rows (same anti-flicker rule as adoptFloatingPnlState).
 */
export function adoptServerMarkShell(
  prev: FloatingPnlState | null,
  serverMark: number,
  serverMarkAt: number,
  opts?: AdoptFloatingOpts,
): FloatingPnlState {
  const dropKeys = opts?.fixedKeys ?? null;
  const signals = prev?.signals ?? [];
  const positions = prev?.positions ?? [];
  return {
    mark: serverMark,
    updatedAt: serverMarkAt,
    signals: dropKeys
      ? signals.filter((s) => !dropKeys.has(s.key))
      : signals,
    positions: dropKeys
      ? positions.filter((p) => !dropKeys.has(p.key))
      : positions,
  };
}
