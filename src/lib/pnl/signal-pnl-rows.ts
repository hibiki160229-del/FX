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

function fromRemote(r: FloatingSignalRow): SignalPnlLiveRow {
  return {
    key: r.key,
    side: r.side,
    labelJa: r.labelJa,
    title: r.title,
    when: r.when,
    entryPrice: r.entryPrice,
    takeProfit: r.takeProfit,
    stopLoss: r.stopLoss,
    pnl: r.pnl,
    move: r.move,
    valuedAt: r.valuedAt,
  };
}

/**
 * Build open (non-frozen) シグナル仮損益 rows.
 *
 * Prefer local notice + mark when any are still open. If every local notice is
 * frozen (or the feed is empty) but the always-on server snapshot still has
 * open MTM rows, show those — otherwise the desk stays empty while keepalive
 * reports floatingSignals > 0.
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
      liveRows: remote.map(fromRemote),
      frozenCount: 0,
      usedRemote: true,
    };
  }

  let frozenCount = 0;
  const live: SignalPnlLiveRow[] = [];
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
    live.push({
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

  live.sort((a, b) => b.when - a.when);
  const capped = live.slice(0, LIVE_CAP);
  if (capped.length > 0) {
    return { liveRows: capped, frozenCount, usedRemote: false };
  }

  // Local live empty (including "all frozen") — still show server open MTM.
  if (remote.length > 0) {
    return {
      liveRows: remote.map(fromRemote),
      frozenCount,
      usedRemote: true,
    };
  }

  return { liveRows: [], frozenCount, usedRemote: false };
}
