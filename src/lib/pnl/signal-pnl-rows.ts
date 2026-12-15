import type { SignalNotice } from "@/lib/notices";
import { zoneAwarePnl } from "@/lib/paper/pnl";
import type { FloatingSignalRow } from "@/lib/push/floating-pnl-store";

export type SignalPnlLiveRow = {
  key: string;
  side: "long" | "short";
  labelJa: string;
  title: string;
  when: number;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
  pnl: number;
  move: number;
  valuedAt: number;
};

const LIVE_CAP = 12;

function fromRemote(
  r: FloatingSignalRow,
  pnl: number,
  move: number,
  valuedAt: number,
): SignalPnlLiveRow {
  return {
    key: r.key,
    side: r.side,
    labelJa: r.labelJa,
    title: r.title,
    when: r.when,
    entryPrice: r.entryPrice,
    takeProfit: r.takeProfit,
    stopLoss: r.stopLoss,
    pnl: pnl === 0 ? 0 : pnl,
    move,
    valuedAt,
  };
}

/**
 * Build open (non-frozen) シグナル仮損益 rows.
 *
 * Prefer local notice + mark for overlapping notice ids (live recompute).
 * Union in still-open remote rows local does not have — a partial local open
 * set used to hide a richer server book and make the panel "shrink".
 */
export function selectSignalPnlLiveRows(opts: {
  markOk: boolean;
  mark: number;
  notices: SignalNotice[];
  remoteSignals?: FloatingSignalRow[] | null;
}): { liveRows: SignalPnlLiveRow[]; frozenCount: number; usedRemote: boolean } {
  const remote = opts.remoteSignals ?? [];

  if (!opts.markOk) {
    if (remote.length === 0) {
      return { liveRows: [], frozenCount: 0, usedRemote: false };
    }
    return {
      liveRows: remote
        .map((r) => fromRemote(r, r.pnl, r.move, r.valuedAt))
        .sort((a, b) => b.when - a.when)
        .slice(0, LIVE_CAP),
      frozenCount: 0,
      usedRemote: true,
    };
  }

  let frozenCount = 0;
  /** noticeId → live row (local preferred). */
  const byNoticeId = new Map<string, SignalPnlLiveRow>();

  // Scan the full feed first — capping before the freeze filter used to hide
  // open rows that sat behind older frozen notices.
  for (const n of opts.notices) {
    const z = zoneAwarePnl(
      n.side,
      n.entryPrice,
      opts.mark,
      1,
      n.takeProfit,
      n.stopLoss,
    );
    if (z.frozen) {
      frozenCount += 1;
      continue;
    }
    byNoticeId.set(n.id, {
      key: `${n.id}:${n.receivedAt}`,
      side: n.side,
      labelJa: n.labelJa,
      title: n.title,
      when: n.receivedAt,
      entryPrice: n.entryPrice,
      takeProfit: n.takeProfit,
      stopLoss: n.stopLoss,
      pnl: z.pnl,
      move: z.move,
      valuedAt: z.valuedAt,
    });
  }

  const localOpenCount = byNoticeId.size;

  for (const r of remote) {
    if (byNoticeId.has(r.noticeId)) continue;
    const z = zoneAwarePnl(
      r.side,
      r.entryPrice,
      opts.mark,
      1,
      r.takeProfit,
      r.stopLoss,
    );
    // Client adopt may still hold a row the server already froze — drop it.
    if (z.frozen) continue;
    byNoticeId.set(r.noticeId, fromRemote(r, z.pnl, z.move, z.valuedAt));
  }

  const capped = [...byNoticeId.values()]
    .sort((a, b) => b.when - a.when)
    .slice(0, LIVE_CAP);

  if (capped.length === 0) {
    return { liveRows: [], frozenCount, usedRemote: false };
  }

  return {
    liveRows: capped,
    frozenCount,
    usedRemote: localOpenCount === 0,
  };
}
