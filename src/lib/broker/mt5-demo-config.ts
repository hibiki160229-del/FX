/**
 * Limits for demo-account auto trading. The EA (mt5/MoneyGameDemo.mq5) holds
 * the same ceilings and enforces them itself, whatever the server sends.
 */
export const DEMO_LIMITS = {
  symbol: "USDJPY",
  /**
   * The app's "¥30,000" lot pays ¥30,000 per ¥1 move (pricePnlJpy), which is
   * what 30,000 USD does on USD/JPY: 0.30 standard lots.
   */
  maxUnits: 30_000,
  unitsPerLot: 100_000,
  budgetJpy: 200_000,
  /** Largest loss at the stop for one trade (1.5% of budget). */
  riskPerTradeJpy: 3_000,
  /** Realized plus floating loss per JST day (3% of budget). */
  dailyLossJpy: 6_000,
  /** Exposure ceiling as a multiple of the budget (Japan's retail limit). */
  maxLeverage: 25,
  maxPositions: 1,
  maxTradesPerDay: 10,
  cooldownSec: 300,
  maxSignalAgeSec: 90,
  maxDriftPips: 3,
  maxSpreadPips: 1,
  maxSlippagePips: 1,
  minStopPips: 3,
  maxStopPips: 100,
  pollSec: 10,
} as const;

export const DEMO_FRESH_MS = 60_000;

const PIP = 0.01;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export type DemoSignal = {
  id: string;
  side: "long" | "short";
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
  /** Unix seconds of the signal bar. */
  at: number;
};

export type DemoOrderPlan = {
  side: "buy" | "sell";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  units: number;
};

/** Units whose stop-out stays inside the risk limit and exposure ceiling. */
export function demoUnits(entry: number, stopDistance: number): number {
  const L = DEMO_LIMITS;
  const raw = Math.min(L.maxUnits, L.riskPerTradeJpy / stopDistance, (L.budgetJpy * L.maxLeverage) / entry);
  return Math.max(0, Math.floor(raw / 1000) * 1000);
}

/** Turns a server-computed signal into an order, or null when unusable. */
export function planDemoOrder(s: DemoSignal, barSec: number, nowMs: number): DemoOrderPlan | null {
  const L = DEMO_LIMITS;
  if (![s.entryPrice, s.takeProfit, s.stopLoss, s.at].every((n) => Number.isFinite(n) && n > 0)) return null;
  if (s.entryPrice < 50 || s.entryPrice > 500) return null;
  const ageSec = nowMs / 1000 - s.at;
  if (ageSec > 2 * barSec + 120 || ageSec < -120) return null;

  const dir = s.side === "long" ? 1 : -1;
  const entry = round3(s.entryPrice);
  let risk = (entry - s.stopLoss) * dir;
  let reward = (s.takeProfit - entry) * dir;
  if (risk <= 0 || reward <= 0) return null;
  if (risk > L.maxStopPips * PIP) return null;
  const floor = L.minStopPips * PIP;
  if (risk < floor) {
    // Keep the signal's reward ratio when the stop is too tight to trade.
    reward = Math.max(reward, (reward / risk) * floor);
    risk = floor;
  }
  const units = demoUnits(entry, risk);
  if (units < 1000) return null;
  return {
    side: dir === 1 ? "buy" : "sell",
    entry,
    stopLoss: round3(entry - dir * risk),
    takeProfit: round3(entry + dir * reward),
    units,
  };
}

export const DEMO_REASONS: Record<string, string> = {
  not_demo: "デモ口座ではありません",
  stale: "シグナルが古い",
  drift: "価格が動いた",
  spread: "スプレッドが広い",
  max_positions: "保有中のポジションがある",
  daily_loss: "1日の損失上限",
  daily_count: "1日の回数上限",
  cooldown: "前回の注文から5分以内",
  duplicate: "重複",
  invalid: "注文内容が不正",
  no_quote: "価格を取得できない",
  trade_off: "MT5 のアルゴリズム取引がオフ",
  size: "数量が小さすぎる",
  margin: "証拠金不足",
  broker: "ブローカーが拒否",
  no_stops: "損切り・利確を設定できず決済",
  stopped: "停止中",
};

export const DEMO_EA_STATES: Record<string, string> = {
  ready: "待機中",
  off: "停止中",
  not_demo: "デモ口座にログインしてください",
  offline: "MT5 がオフラインです",
  trade_off: "MT5 の「アルゴリズム取引」をオンにしてください",
  no_symbol: "MT5 に USDJPY がありません",
  daily_loss: "今日の損失上限に達したので停止中",
  other_account: "開始したときと別の口座です",
};
