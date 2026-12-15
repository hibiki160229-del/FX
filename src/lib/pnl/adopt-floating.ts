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
): T[] {
  const map = new Map<string, T>();
  for (const row of prev) map.set(row.key, row);
  for (const row of incoming) map.set(row.key, row);
  return [...map.values()]
    .sort((a, b) => {
      const aw = "when" in a ? Number((a as { when: number }).when) : 0;
      const bw = "when" in b ? Number((b as { when: number }).when) : 0;
      return bw - aw;
    })
    .slice(0, cap);
}

/**
 * Adopt a server floating / open-MTM snapshot into desk state.
 *
 * Empty *or thinner* server payloads must not wipe richer in-memory open
 * rows — cold keepalive / notice-cap rebuilds often return a usable mark
 * with a subset of signals, which made シグナル仮損益 shrink then refill.
 * Union by key (incoming wins on overlap); refresh mark from the newer
 * snapshot when both exist.
 */
export function adoptFloatingPnlState(
  prev: FloatingPnlState | null,
  incoming: FloatingPnlState | null | undefined,
): FloatingPnlState | null {
  if (!incoming || !isUsableMark(incoming.mark)) {
    return prev;
  }
  if (!prev) return incoming;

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
    ),
    positions: mergeByKey(prevPositions, incomingPositions, FLOATING_SIGNAL_SOFT_CAP),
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
): FloatingPnlState {
  return {
    mark: serverMark,
    updatedAt: serverMarkAt,
    signals: prev?.signals ?? [],
    positions: prev?.positions ?? [],
  };
}
