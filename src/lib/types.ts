export type OhlcvBar = {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type IndicatorId = "ma" | "ema" | "rsi" | "macd" | "bb";

export type IndicatorState = Record<IndicatorId, boolean>;

export type SignalSide = "long" | "short" | "neutral";

export type SignalHint = {
  id: string;
  side: SignalSide;
  title: string;
  reason: string;
  strength: number; // 0..1
  at: number; // unix seconds of the bar that triggered
  /** Yahoo/OANDA interval this hint was evaluated on (e.g. 5m, 15m, 1h). */
  interval?: string;
};

export type TradeSide = "buy" | "sell";

export type Position = {
  id: string;
  side: TradeSide;
  lots: number;
  entryPrice: number;
  openedAt: number;
  /** Reference TP from TA levels at open (optional for legacy rows). */
  takeProfit?: number;
  /** Reference SL from TA levels at open (optional for legacy rows). */
  stopLoss?: number;
  /** Why the ticket was opened (manual / signal title). */
  note?: string;
  /**
   * EntryAlert / server notice id when this ticket was opened from a signal
   * (auto or one-click). Used to keep paper fills idempotent across devices.
   */
  sourceAlertId?: string;
};

export type TradeLogEntry = {
  id: string;
  side: TradeSide;
  lots: number;
  price: number;
  pnl: number;
  at: number;
  note: string;
};

export type PaperState = {
  balance: number;
  positions: Position[];
  history: TradeLogEntry[];
  updatedAt: number;
};
