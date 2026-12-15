import { isUsableMark } from "@/lib/paper/zones";
import type { FloatingPnlState } from "@/lib/push/floating-pnl-store";

/**
 * Adopt a server floating / open-MTM snapshot into desk state.
 *
 * Empty or thinner server payloads must not wipe a richer in-memory view —
 * that flicker made シグナル仮損益 vanish after a cold keepalive tick or
 * process restart, then reappear on the next densify. Prefer non-empty
 * signal rows; refresh mark from the newer snapshot when both exist.
 */
export function adoptFloatingPnlState(
  prev: FloatingPnlState | null,
  incoming: FloatingPnlState | null | undefined,
): FloatingPnlState | null {
  if (!incoming || !isUsableMark(incoming.mark)) {
    return prev;
  }
  if (!prev) return incoming;

  const incomingSignals = Array.isArray(incoming.signals)
    ? incoming.signals
    : [];
  const prevSignals = Array.isArray(prev.signals) ? prev.signals : [];

  if (incomingSignals.length > 0) {
    return incoming;
  }

  // Incoming mark-only / empty open book: keep prior open rows so the panel
  // does not flash empty while closed-app MTM is still catching up.
  if (prevSignals.length > 0) {
    const markNewer = incoming.updatedAt >= prev.updatedAt;
    return {
      mark: markNewer ? incoming.mark : prev.mark,
      updatedAt: Math.max(incoming.updatedAt, prev.updatedAt),
      signals: prevSignals,
      positions: Array.isArray(incoming.positions)
        ? incoming.positions
        : (prev.positions ?? []),
    };
  }

  return incoming;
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
