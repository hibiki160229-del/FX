import type { EntryAlert } from "@/lib/alerts";
import { zoneAwarePnl } from "@/lib/paper/pnl";
import {
  applyTakeProfitStopLoss,
  openMarket,
  type OpenMarketOpts,
} from "@/lib/paper/broker";
import { isUsableMark } from "@/lib/paper/zones";
import {
  upsertFixedPnlSnapshots,
  type FixedPnlSnapshot,
} from "@/lib/push/fixed-pnl-store";
import {
  listServerNotices,
  type ServerSignalNotice,
} from "@/lib/push/server-notices";
import { resolveLiveQuote } from "@/lib/providers";
import type { PaperState, Position } from "@/lib/types";
import { loadServerPaper, saveServerPaper } from "./server-store";

/** Same default lot size as TradingDesk signal fills. */
export const AUTO_SIGNAL_LOTS = 1;

export type AutoEnterResult = {
  opened: boolean;
  skippedReason?: "duplicate" | "bad_price" | "rejected";
  paper: PaperState;
  position?: Position;
};

export type ManagePaperResult = {
  paper: PaperState;
  closed: { id: string; reason: "tp" | "sl"; pnl: number }[];
  fixedUpserted: number;
  mark: number | null;
};

function hasSourceAlert(paper: PaperState, alertId: string): boolean {
  return paper.positions.some((p) => p.sourceAlertId === alertId);
}

function optsFromAlert(
  alert: EntryAlert | ServerSignalNotice,
  openedAt?: number,
): OpenMarketOpts {
  return {
    takeProfit: alert.takeProfit,
    stopLoss: alert.stopLoss,
    note: `自動・シグナル・${alert.title}`,
    sourceAlertId: alert.id,
    openedAt,
  };
}

/**
 * Open one virtual ticket for a server notice / entry alert (idempotent).
 * Paper-only — never touches a live broker.
 */
export async function autoEnterFromAlert(
  alert: EntryAlert | ServerSignalNotice,
  opts?: { price?: number; openedAt?: number },
): Promise<AutoEnterResult> {
  const paper = await loadServerPaper();
  if (hasSourceAlert(paper, alert.id)) {
    return { opened: false, skippedReason: "duplicate", paper };
  }

  const price =
    opts?.price != null && isUsableMark(opts.price)
      ? opts.price
      : alert.entryPrice;
  if (!isUsableMark(price)) {
    return { opened: false, skippedReason: "bad_price", paper };
  }

  const side = alert.side === "long" ? "buy" : "sell";
  const next = openMarket(
    paper,
    side,
    AUTO_SIGNAL_LOTS,
    price,
    optsFromAlert(alert, opts?.openedAt ?? ("receivedAt" in alert ? alert.receivedAt : undefined)),
  );
  if (next === paper) {
    return { opened: false, skippedReason: "rejected", paper };
  }

  const saved = await saveServerPaper(next);
  const position = saved.positions.find((p) => p.sourceAlertId === alert.id);
  return { opened: true, paper: saved, position };
}

function fixedFromPosition(
  pos: Position,
  zone: "tp" | "sl",
  pnl: number,
  valuedAt: number,
): FixedPnlSnapshot {
  return {
    key: `pos:${pos.id}`,
    title: pos.note?.trim() || `建玉 ${pos.id}`,
    when: pos.openedAt,
    zone,
    pnl: pnl === 0 ? 0 : pnl,
    kind: "position",
    side: pos.side,
    valuedAt,
    updatedAt: Date.now(),
  };
}

function fixedFromNotice(
  n: ServerSignalNotice,
  zone: "tp" | "sl",
  pnl: number,
  valuedAt: number,
): FixedPnlSnapshot {
  return {
    key: `sig:${n.id}`,
    title: n.title,
    when: n.receivedAt,
    zone,
    pnl: pnl === 0 ? 0 : pnl,
    kind: "signal",
    side: n.side,
    valuedAt,
    updatedAt: Date.now(),
  };
}

/**
 * Apply TP/SL to the durable paper book and freeze notice/position PnL rows
 * so phone/PC see the same 固定仮損益 after being away.
 */
export async function manageOpenPaper(
  mark: number,
): Promise<ManagePaperResult> {
  if (!isUsableMark(mark)) {
    const paper = await loadServerPaper();
    return { paper, closed: [], fixedUpserted: 0, mark: null };
  }

  let paper = await loadServerPaper();
  const snapshots: FixedPnlSnapshot[] = [];

  // Freeze signal-side rows from durable notices (no open ticket required).
  const notices = await listServerNotices();
  for (const n of notices) {
    const z = zoneAwarePnl(
      n.side,
      n.entryPrice,
      mark,
      AUTO_SIGNAL_LOTS,
      n.takeProfit,
      n.stopLoss,
    );
    if (!z.frozen || (z.zone !== "tp" && z.zone !== "sl")) continue;
    snapshots.push(fixedFromNotice(n, z.zone, z.pnl, z.valuedAt));
  }

  // Freeze still-open tickets before auto-close so remote 額 matches.
  for (const pos of paper.positions) {
    const z = zoneAwarePnl(
      pos.side,
      pos.entryPrice,
      mark,
      pos.lots,
      pos.takeProfit,
      pos.stopLoss,
    );
    if (!z.frozen || (z.zone !== "tp" && z.zone !== "sl")) continue;
    snapshots.push(fixedFromPosition(pos, z.zone, z.pnl, z.valuedAt));
  }

  const { state: next, closed } = applyTakeProfitStopLoss(paper, mark);
  if (closed.length > 0) {
    paper = await saveServerPaper(next);
  }

  let fixedUpserted = 0;
  if (snapshots.length > 0) {
    const result = await upsertFixedPnlSnapshots(snapshots);
    fixedUpserted = result.upserted;
  }

  return { paper, closed, fixedUpserted, mark };
}

/** Resolve a live mid and manage the paper book (TP/SL + fixed PnL). */
export async function tickPaperManagement(): Promise<ManagePaperResult> {
  const quote = await resolveLiveQuote();
  const mark = quote && isUsableMark(quote.mid) ? quote.mid : null;
  if (mark == null) {
    const paper = await loadServerPaper();
    return { paper, closed: [], fixedUpserted: 0, mark: null };
  }
  return manageOpenPaper(mark);
}
