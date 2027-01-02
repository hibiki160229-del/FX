/** Demo trading mirrors the app's notices. mt5/MoneyGameDemo.mq5 holds the same values. */
export const DEMO_LIMITS = {
  symbol: "USDJPY",
  /**
   * The app's "¥30,000" lot pays ¥30,000 per ¥1 move (pricePnlJpy), which is
   * what 30,000 USD does on USD/JPY: 0.30 standard lots.
   */
  units: 30_000,
  lots: 0.3,
  /** A notice older than this is no longer opened. */
  maxSignalAgeSec: 120,
  pollSec: 5,
} as const;

export const DEMO_FRESH_MS = 60_000;

export const DEMO_REASONS: Record<string, string> = {
  not_demo: "デモ口座ではありません",
  market_closed: "為替市場が休場中でした",
  stale_quote: "アプリの価格データが古くなっていました",
  stale: "MT5 が2分以内に受け取れませんでした",
  offline: "MT5 が接続されていませんでした",
  duplicate: "同じシグナルは処理済みです",
  invalid: "注文内容が不正です",
  passed: "価格がすでに損切りか利確に届いていました",
  too_close: "損切りか利確がブローカーの最小距離より近いです",
  no_quote: "MT5 で価格を取得できませんでした",
  trade_off: "MT5 のアルゴリズム取引がオフでした",
  netting: "この口座は複数ポジションを持てません",
  margin: "証拠金が足りませんでした",
  broker: "ブローカーが注文を受け付けませんでした",
  no_stops: "損切り・利確を設定できず決済しました",
  stopped: "自動売買を停止しました",
  settled: "注文前にアプリ側で決済されました",
  no_reply: "MT5 から結果が届きませんでした",
};

export const DEMO_EA_STATES: Record<string, string> = {
  ready: "待機中",
  not_demo: "デモ口座にログインしてください",
  offline: "MT5 がオフラインです",
  trade_off: "MT5 の「アルゴリズム取引」をオンにしてください",
  no_symbol: "MT5 に USDJPY がありません",
  netting: "この口座は複数ポジションを持てません（両建て口座が必要です）",
  other_account: "開始したときと別の口座なので停止しました",
};
