import { sql } from "@/lib/db";

/** One open (non-frozen) signal row valued at the server mark. */
export type FloatingSignalRow = {
  key: string;
  noticeId: string;
  side: "long" | "short";
  labelJa: "買い" | "売り";
  title: string;
  when: number;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
  pnl: number;
  move: number;
  valuedAt: number;
};

/** One open paper ticket valued at the server mark (still outside TP/SL). */
export type FloatingPositionRow = {
  key: string;
  positionId: string;
  side: "buy" | "sell";
  title: string;
  when: number;
  entryPrice: number;
  lots: number;
  takeProfit: number | null;
  stopLoss: number | null;
  pnl: number;
  move: number;
  valuedAt: number;
};

/**
 * Durable open MTM snapshot — phone/PC show the same シグナル仮損益 /
 * 含み損益 after being away, until TP/SL freezes into fixed_pnl_snapshots.
 */
export type FloatingPnlState = {
  mark: number;
  updatedAt: number;
  /** Time up to which 1m bars were checked for TP/SL. */
  barsCheckedAt?: number;
  signals: FloatingSignalRow[];
  positions: FloatingPositionRow[];
};

const STATE_ID = "default";

function isSignalRow(raw: unknown): raw is FloatingSignalRow {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as FloatingSignalRow;
  return (
    typeof r.key === "string" &&
    typeof r.noticeId === "string" &&
    (r.side === "long" || r.side === "short") &&
    (r.labelJa === "買い" || r.labelJa === "売り") &&
    typeof r.title === "string" &&
    typeof r.when === "number" &&
    typeof r.entryPrice === "number" &&
    typeof r.takeProfit === "number" &&
    typeof r.stopLoss === "number" &&
    typeof r.pnl === "number" &&
    Number.isFinite(r.pnl) &&
    typeof r.move === "number" &&
    typeof r.valuedAt === "number"
  );
}

function isPositionRow(raw: unknown): raw is FloatingPositionRow {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as FloatingPositionRow;
  return (
    typeof r.key === "string" &&
    typeof r.positionId === "string" &&
    (r.side === "buy" || r.side === "sell") &&
    typeof r.title === "string" &&
    typeof r.when === "number" &&
    typeof r.entryPrice === "number" &&
    typeof r.lots === "number" &&
    typeof r.pnl === "number" &&
    Number.isFinite(r.pnl) &&
    typeof r.move === "number" &&
    typeof r.valuedAt === "number"
  );
}

function parsePayload(raw: unknown): FloatingPnlState | null {
  if (typeof raw === "string") {
    try {
      return parsePayload(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as FloatingPnlState;
  if (
    typeof r.mark !== "number" ||
    !Number.isFinite(r.mark) ||
    r.mark <= 0 ||
    typeof r.updatedAt !== "number" ||
    !Array.isArray(r.signals) ||
    !Array.isArray(r.positions)
  ) {
    return null;
  }
  const signals = r.signals.filter(isSignalRow).map((s) => ({
    ...s,
    pnl: s.pnl === 0 ? 0 : s.pnl,
  }));
  const positions = r.positions.filter(isPositionRow).map((p) => ({
    ...p,
    takeProfit:
      p.takeProfit == null || !Number.isFinite(Number(p.takeProfit))
        ? null
        : Number(p.takeProfit),
    stopLoss:
      p.stopLoss == null || !Number.isFinite(Number(p.stopLoss))
        ? null
        : Number(p.stopLoss),
    pnl: p.pnl === 0 ? 0 : p.pnl,
  }));
  return {
    mark: r.mark,
    updatedAt: r.updatedAt,
    ...(typeof r.barsCheckedAt === "number" ? { barsCheckedAt: r.barsCheckedAt } : {}),
    signals,
    positions,
  };
}

export function emptyFloatingPnlState(now = Date.now()): FloatingPnlState {
  return { mark: 0, updatedAt: now, signals: [], positions: [] };
}

export async function loadFloatingPnlState(): Promise<FloatingPnlState | null> {
  const rows = await sql<{ payload: unknown }>(
    `select payload from floating_pnl_state where id = $1 limit 1`,
    [STATE_ID],
  );
  if (rows.length === 0) return null;
  return parsePayload(rows[0].payload);
}

export async function saveFloatingPnlState(
  state: FloatingPnlState,
): Promise<FloatingPnlState> {
  const now = Date.now();
  const next: FloatingPnlState = {
    mark: state.mark,
    updatedAt: now,
    ...(state.barsCheckedAt != null ? { barsCheckedAt: state.barsCheckedAt } : {}),
    signals: state.signals.map((s) => ({
      ...s,
      pnl: s.pnl === 0 ? 0 : s.pnl,
    })),
    positions: state.positions.map((p) => ({
      ...p,
      pnl: p.pnl === 0 ? 0 : p.pnl,
    })),
  };
  await sql(
    `insert into floating_pnl_state (id, payload, mark, updated_at_ms)
     values ($1, $2::jsonb, $3, $4)
     on conflict (id) do update set
       payload = excluded.payload,
       mark = excluded.mark,
       updated_at_ms = excluded.updated_at_ms`,
    [STATE_ID, JSON.stringify(next), next.mark, next.updatedAt],
  );
  return next;
}
