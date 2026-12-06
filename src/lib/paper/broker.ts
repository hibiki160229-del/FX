import { effectiveMarkForPnl, isUsableMark } from "@/lib/paper/zones";
import type { PaperState, Position, TradeLogEntry, TradeSide } from "@/lib/types";

export const INITIAL_BALANCE = 1_000_000; // JPY virtual
export const LOT_JPY_NOTIONAL = 30_000; // 1 lot ≈ ¥30k notional for signal / paper PnL

export type OpenMarketOpts = {
  takeProfit?: number;
  stopLoss?: number;
  note?: string;
  /** Link to EntryAlert / server notice for idempotent signal fills. */
  sourceAlertId?: string;
  /** Override openedAt (ms) — used when replaying a notice received while away. */
  openedAt?: number;
};

export function createInitialPaperState(): PaperState {
  return {
    balance: INITIAL_BALANCE,
    positions: [],
    history: [],
    // 0 = empty shell. Must not beat a richer server book on adopt/PUT.
    updatedAt: 0,
  };
}

export function paperBookSize(state: PaperState): number {
  return state.positions.length + state.history.length;
}

function uid(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Unrealized PnL in JPY for open positions at mark.
 * Inside 利確圏 / 損切圏, each ticket is valued at its TP/SL (frozen).
 */
export function unrealizedPnl(positions: Position[], mark: number): number {
  if (!isUsableMark(mark)) return 0;
  return positions.reduce((sum, p) => {
    const { mark: valuedAt } = effectiveMarkForPnl(
      p.side,
      mark,
      p.takeProfit,
      p.stopLoss,
    );
    const dir = p.side === "buy" ? 1 : -1;
    const pipMove = (valuedAt - p.entryPrice) * dir;
    const pnl = pipMove * (p.lots * LOT_JPY_NOTIONAL);
    return sum + (pnl === 0 ? 0 : pnl);
  }, 0);
}

/** Realized PnL from closed trades in history. */
export function realizedPnl(history: TradeLogEntry[]): number {
  return history.reduce((sum, t) => sum + (Number.isFinite(t.pnl) ? t.pnl : 0), 0);
}

/** Closed-trade win rate (excludes opens with pnl === 0). */
export function closedWinRate(history: TradeLogEntry[]): {
  wins: number;
  losses: number;
  rate: number | null;
} {
  const closed = history.filter((t) => t.pnl !== 0);
  if (closed.length === 0) return { wins: 0, losses: 0, rate: null };
  const wins = closed.filter((t) => t.pnl > 0).length;
  const losses = closed.length - wins;
  return { wins, losses, rate: wins / closed.length };
}

export function openMarket(
  state: PaperState,
  side: TradeSide,
  lots: number,
  price: number,
  opts?: OpenMarketOpts,
): PaperState {
  if (lots <= 0 || !Number.isFinite(price) || price <= 0) return state;

  // Soft risk cap: refuse if notional would exceed 50× cash (paper only).
  const notional = lots * LOT_JPY_NOTIONAL;
  if (notional > state.balance * 50) return state;

  const openedAt =
    opts?.openedAt != null && Number.isFinite(opts.openedAt)
      ? opts.openedAt
      : Date.now();
  const position: Position = {
    id: uid("pos"),
    side,
    lots,
    entryPrice: price,
    openedAt,
    takeProfit:
      opts?.takeProfit != null && Number.isFinite(opts.takeProfit)
        ? opts.takeProfit
        : undefined,
    stopLoss:
      opts?.stopLoss != null && Number.isFinite(opts.stopLoss)
        ? opts.stopLoss
        : undefined,
    note: opts?.note,
    sourceAlertId:
      typeof opts?.sourceAlertId === "string" && opts.sourceAlertId
        ? opts.sourceAlertId
        : undefined,
  };

  const defaultNote =
    side === "buy" ? "成行買い（仮想）" : "成行売り（仮想）";
  const entry: TradeLogEntry = {
    id: uid("tr"),
    side,
    lots,
    price,
    pnl: 0,
    at: Date.now(),
    note: opts?.note?.trim() ? opts.note.trim() : defaultNote,
  };

  return {
    balance: state.balance,
    positions: [...state.positions, position],
    history: [entry, ...state.history].slice(0, 100),
    updatedAt: Date.now(),
  };
}

/** Close one position at mark; realize PnL into cash balance. */
export function closePosition(
  state: PaperState,
  positionId: string,
  mark: number,
  note = "決済（仮想）",
): PaperState {
  const pos = state.positions.find((p) => p.id === positionId);
  if (!pos || !Number.isFinite(mark)) return state;

  const dir = pos.side === "buy" ? 1 : -1;
  const rawPnl = (mark - pos.entryPrice) * dir * (pos.lots * LOT_JPY_NOTIONAL);
  const pnl = rawPnl === 0 ? 0 : rawPnl;

  const closeSide: TradeSide = pos.side === "buy" ? "sell" : "buy";
  const entry: TradeLogEntry = {
    id: uid("tr"),
    side: closeSide,
    lots: pos.lots,
    price: mark,
    pnl,
    at: Date.now(),
    note,
  };

  return {
    balance: state.balance + pnl,
    positions: state.positions.filter((p) => p.id !== positionId),
    history: [entry, ...state.history].slice(0, 100),
    updatedAt: Date.now(),
  };
}

/**
 * Auto-close positions that have entered 利確圏 / 損切圏 at mark.
 * Closes at the TP/SL level (not the overshooting live mark) so realized
 * PnL matches the frozen 仮損益. TP is checked before SL on the same tick.
 */
export function applyTakeProfitStopLoss(
  state: PaperState,
  mark: number,
): { state: PaperState; closed: { id: string; reason: "tp" | "sl"; pnl: number }[] } {
  // mark<=0 (loading / failed quote) must not auto-close — false SL/TP on WEB.
  if (!isUsableMark(mark) || state.positions.length === 0) {
    return { state, closed: [] };
  }

  let next = state;
  const closed: { id: string; reason: "tp" | "sl"; pnl: number }[] = [];

  for (const pos of state.positions) {
    const stillOpen = next.positions.some((p) => p.id === pos.id);
    if (!stillOpen) continue;

    const eff = effectiveMarkForPnl(
      pos.side,
      mark,
      pos.takeProfit,
      pos.stopLoss,
    );
    if (!eff.frozen || (eff.zone !== "tp" && eff.zone !== "sl")) continue;

    const reason = eff.zone;
    const note =
      reason === "tp" ? "利確（自動・仮想）" : "損切（自動・仮想）";
    const before = next.balance;
    next = closePosition(next, pos.id, eff.mark, note);
    closed.push({
      id: pos.id,
      reason,
      pnl: next.balance - before,
    });
  }

  return { state: next, closed };
}

export function equity(state: PaperState, mark: number): number {
  return state.balance + unrealizedPnl(state.positions, mark);
}
