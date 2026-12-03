import type { PaperState, Position, TradeLogEntry } from "@/lib/types";
import { createInitialPaperState } from "./broker";

const KEY = "enmyaku.paper.v1";

function finitePositive(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function coerceFinite(n: unknown): number | null {
  if (typeof n === "number" && Number.isFinite(n)) return n;
  if (typeof n === "string" && n.trim() !== "") {
    const v = Number(n);
    if (Number.isFinite(v)) return v;
  }
  return null;
}

function sanitizePosition(raw: unknown): Position | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== "string" || !p.id) return null;
  if (p.side !== "buy" && p.side !== "sell") return null;
  const entryPrice = coerceFinite(p.entryPrice);
  const lots = coerceFinite(p.lots);
  const openedAt = coerceFinite(p.openedAt);
  if (entryPrice == null || !finitePositive(entryPrice)) return null;
  if (lots == null || lots <= 0) return null;
  if (openedAt == null) return null;
  const takeProfit = coerceFinite(p.takeProfit);
  const stopLoss = coerceFinite(p.stopLoss);
  return {
    id: p.id,
    side: p.side,
    lots,
    entryPrice,
    openedAt,
    takeProfit:
      takeProfit != null && Number.isFinite(takeProfit) ? takeProfit : undefined,
    stopLoss:
      stopLoss != null && Number.isFinite(stopLoss) ? stopLoss : undefined,
    note: typeof p.note === "string" ? p.note : undefined,
    sourceAlertId:
      typeof p.sourceAlertId === "string" && p.sourceAlertId
        ? p.sourceAlertId
        : undefined,
  };
}

/** Shared sanitizer for localStorage + Postgres paper payloads. */
export function sanitizePaperState(raw: unknown): PaperState | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = raw as Partial<PaperState>;
  const balance = coerceFinite(parsed.balance);
  if (
    balance == null ||
    !Array.isArray(parsed.positions) ||
    !Array.isArray(parsed.history)
  ) {
    return null;
  }
  const positions = parsed.positions
    .map(sanitizePosition)
    .filter((p): p is Position => p != null);
  const history = parsed.history
    .map(sanitizeHistory)
    .filter((t): t is TradeLogEntry => t != null);
  const empty = positions.length === 0 && history.length === 0;
  // Empty shells default to 0 so they never outrank durable server history.
  const updatedAt =
    coerceFinite(parsed.updatedAt) ?? (empty ? 0 : Date.now());
  return { balance, positions, history, updatedAt };
}

function sanitizeHistory(raw: unknown): TradeLogEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== "string" || !t.id) return null;
  if (t.side !== "buy" && t.side !== "sell") return null;
  const lots = coerceFinite(t.lots);
  const price = coerceFinite(t.price);
  const pnl = coerceFinite(t.pnl);
  const at = coerceFinite(t.at);
  if (lots == null || price == null || pnl == null || at == null) return null;
  return {
    id: t.id,
    side: t.side,
    lots,
    price,
    pnl: pnl === 0 ? 0 : pnl,
    at,
    note: typeof t.note === "string" ? t.note : "",
  };
}

export function loadPaperState(): PaperState {
  if (typeof window === "undefined") return createInitialPaperState();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return createInitialPaperState();
    return sanitizePaperState(JSON.parse(raw)) ?? createInitialPaperState();
  } catch {
    return createInitialPaperState();
  }
}

export function savePaperState(state: PaperState) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(state));
}

export function resetPaperState(): PaperState {
  const next = createInitialPaperState();
  savePaperState(next);
  return next;
}
