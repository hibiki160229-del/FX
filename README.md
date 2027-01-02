# 円脈 ENMYAKU

USD/JPY テクニカル分析＆シグナル仮損益の Web アプリ（v1）。

## 機能

- USD/JPY ローソク足チャート（**Twelve Data** 優先・`TWELVE_DATA_API_KEY` 時／なければ **Yahoo** → 任意 OANDA → サンプル）
- **準リアルタイム** — Yahoo Finance の高頻度価格ポーリング（APIキー不要）をシグナル／エントリー（買い・売り・利確・損切）に反映。ツールバーに「Yahoo ライブ／ライブ／遅延」とアクティブソース表示
- 指標トグル: MA / EMA / RSI / MACD / Bollinger
- **常時自動分析** — 約 **5分** 周期で時間足 OHLCV 取得→バックテスト→通過ルール自動採用
- ルールベースのシグナルヒント（日本語）
- エントリーアラート（トースト／お知らせフィード）
- **スマホ Web Push** — サーバーが約1分ごとにシグナル監視。デスクを閉じてもプッシュ（PWA／ホーム画面追加。iOS は 16.4+ でホーム追加後）
- お知らせ連動の **シグナル仮損益**（浮動）と **固定仮損益**（TP/SL 圏ヒットで円建て固定）

## ライブ価格（デフォルト・無料）

**Secrets 不要。** Yahoo Finance chart API（`USDJPY=X`）から mid を約2秒間隔で取得し、SSE（`/api/pricing/stream`）経由でデスクに配信します。

- 取引時間中は概ね1–5秒程度の鮮度
- bid/ask は mid から小さな半スプレッドを推定（チャート・アラート用）
- OHLCV 骨格: Twelve Data（キーあり）または Yahoo 1分足（約30秒ポーリング）

## Twelve Data（任意・推奨・長い 1m 履歴）

`TWELVE_DATA_API_KEY` があるとき OHLCV は Twelve Data `/time_series` を優先します。`outputsize` ≤ 5000 のため、長い履歴は `start_date` / `end_date` ウィンドウでページングします（1m はクレジットが許す範囲で **約1年** を目標）。

| 項目 | 内容 |
|------|------|
| `TWELVE_DATA_API_KEY` | Twelve Data API キー（任意・推奨） |
| Free Basic レート | **8 credits/分**・**800/日**（`/time_series` = 1 credit/symbol） |
| フォールバック | キーなし／失敗時は **Yahoo**（1m ≈ 7日） |

Cursor の App Secrets に同名を bind してから republish。**チャットにキーを貼らないでください。**

## 自動売買経路（MT5 ブリッジ推奨・自動発注オフ）

OANDA JP の **REST** は Gold＋プロ＋NY残高¥25万が必要です。Gold を維持できない場合は **MT5標準API**（口座開設のみ・東京 TY3 スタンダード）を使います。OANDA の本番口座はワンタイムパスワードが必須で Python 連携が失敗しやすいため、ログイン済みの MT5 の中で動く MQL5 プログラム（`src/lib/broker/mt5-ea.ts`）を使います。デスク上部の「MT5接続」からダウンロードでき、接続確認だけを行います。

| 名前 | 内容 |
|------|------|
| `MT5_SERVER_LABEL` | 表示用サーバー名（任意・既定 `OANDA-Japan MT5 Live`） |
| `MT5_DEFAULT_VOLUME` | 既定ロット（任意・既定 `0.01`） |
| `EXECUTION_BACKEND` | `mt5_bridge`（既定）または将来の `oanda_rest` |

**`AUTO_TRADE_HARD_OFF` はコード上 true** — 心拍・接続 UI のみ有効。実注文キューはハードオフ解除後です。接続キーはサーバーが生成し、ハッシュだけを保存します。

### デモ口座の自動売買

デスクの「デモ自動売買」から別の EA（`mt5/MoneyGameDemo.mq5`）を入れます。初期状態はオフです。新しく記録されたお知らせ（サーバー計算分と、ログイン中のデスクから届いた分）を同じ方向・損切り・利確のまま専用キュー（`mt5_demo_orders`）に積み、アプリ側で決済されたら EA も決済します。EA は `ACCOUNT_TRADE_MODE_DEMO` 以外では発注しません。本番用の `AUTO_TRADE_HARD_OFF` と既存の接続はそのままです。アプリの 1 lot（¥30,000）は 1 円の値動きで ¥30,000 の損益になるため、30,000 通貨 = 0.30 ロットに対応させています。設定値は `src/lib/broker/mt5-demo-config.ts`。

新規シグナルは為替市場の取引時間内（NY 時間 日曜17時〜金曜17時、元日を除く）で、価格が5分以内のときだけ出ます（`src/lib/realtime/market-hours.ts`）。EA を編集したら `node scripts/gen-mt5-demo.mjs` を実行し、`npx tsx scripts/smoke-mt5-demo.ts` で確認します。

## OANDA 口座モード（デモ ⇄ 本口座・REST 任意）

デスクで **耐久な有効口座** を切替できます（REST プローブ用・任意）。既定は **デモ口座**。切替は接続先の選択のみで、**自動売買はハードオフ**のままです。チャートの主配信は Yahoo のままです。

| 名前 | 内容 |
|------|------|
| `OANDA_API_TOKEN` / `OANDA_ACCOUNT_ID` | Practice（デモ） |
| `OANDA_LIVE_API_TOKEN` / `OANDA_LIVE_ACCOUNT_ID` | fxTrade **live**（本口座・REST 任意） |
| `LIVE_BUDGET_JPY` | 予算目安（任意・非シークレット、既定 `200000`） |
| `LIVE_LOT_JPY` | 1ロット換算円（任意・非シークレット、既定 `30000`） |

両セットを [App Secrets](https://cursor.com/dashboard/apps/security/secrets) に登録可能。有効モード側の接続プローブ（口座 summary の読み取り）のみ実行。残高などの機微値は公開 JSON に出しません。モードは DB（`broker_account_mode`）に保存。

## データ鮮度

| 項目 | 実態 |
|------|------|
| 優先配信 | **Yahoo Finance** 価格ポーリング（SSE 経由・約2秒） |
| 任意追加 | OANDA Practice stream / REST / S5（Secrets がある場合のみ） |
| OHLCV 骨格 | Twelve Data（キー時）または Yahoo `5d` / `1m`（約30秒、キャッシュ TTL 15秒） |
| フォールバック | Twelve Data → Yahoo →（任意）OANDA 足 → サンプル |
| ルール発見 | 約5分周期・`3mo` / `1h` |

## API

| 経路 | 役割 |
|------|------|
| `GET /api/pricing` | 最新 mid/bid/ask + プロバイダ状態 |
| `GET /api/pricing/stream` | Yahoo（＋任意 OANDA）の SSE |
| `GET /api/ohlcv` | キャッシュ付き OHLCV |
| `instrumentation.ts` → `startAnalysisScheduler()` | 常時分析 |
| `GET /api/analysis/status` | 最終実行・次回予定 |
| `GET /api/push/vapid` | Web Push 公開鍵 |
| `POST /api/push/subscribe` | 購読登録 |
| `POST /api/push/unsubscribe` | 購読解除 |
| `GET /api/signals/recent` | サーバー監視のお知らせ + 固定/浮動仮損益 |
| `GET`/`PUT /api/paper` | レガシー耐久ペーパー口座（UI 非表示・新規自動発注なし） |
| `GET /api/broker/status` | 有効口座＋MT5ブリッジ状態（読み取り・`ordersEnabled: false`） |
| `GET`/`PUT /api/broker/mode` | 耐久な口座モード切替（自動売買はオンにしない） |
| `GET /api/desk/session` | デスク UI が解除済みか |
| `POST /api/desk/unlock` | `DESK_PASSWORD` をサーバーで照合し、httpOnly Cookie を発行 |
| `GET`/`POST /api/desk/mt5` | MT5 接続状態の確認と接続ファイルの発行・解除 |
| `GET`/`POST /api/desk/mt5-demo` | デモ自動売買の状態・開始・停止・ファイル取得 |
| `POST /api/broker/mt5/demo` | デモ EA の同期（デモ専用キー） |
| `POST /api/broker/mt5/heartbeat` | ブリッジ心拍（デスクで発行した接続キー） |
| `GET /api/broker/mt5/intents` | ブリッジがインテントを claim（hard-off 時は空） |
| `POST /api/broker/mt5/intents/[id]/ack` | 発注結果の ack/fail |
| `instrumentation.ts` → `startSignalWatcher()` | 約1分周期のシグナル監視＋お知らせ＋TP/SL 固定仮損益／約15秒周期のシグナル仮損益 MTM（稼働中） |

### Web Push（任意・推奨）

未設定時は起動時に `.data/vapid.json` へ自動生成します。再デプロイでキーが変わると購読が無効になるため、本番では Secrets に固定を推奨:

| 名前 | 内容 |
|------|------|
| `VAPID_PUBLIC_KEY` | VAPID 公開鍵 |
| `VAPID_PRIVATE_KEY` | VAPID 秘密鍵 |
| `VAPID_SUBJECT` | 例: `mailto:you@example.com`（任意） |

デスクの「スマホ通知」からオン。iPhone はホーム画面追加後に通知許可。

プロバイダ抽象: `src/lib/providers/`（Twelve Data / Yahoo / 任意 OANDA / sample）。デスク定数: `src/lib/realtime/`。

## 起動

```bash
npm install
npm run dev
```

ブラウザで http://localhost:3000 を開く。

## 休止防止（無料の外部 cron）

GitHub Actions の keepalive は廃止しました。アプリを Public にし、`DESK_PASSWORD` で保護したうえで、cron-job.org などの外部 cron から `GET /api/cron/tick` を1分ごとに呼びます。

- デスクは `DESK_PASSWORD` でログインしたセッションだけが開けます。API キーやトークンでは開けません。外部から呼べるのは、下記の tick 専用キーによる `GET /api/cron/tick` と、MT5 接続キーによるブリッジ用 API だけです。
- ログイン試行は接続元ごとに15分で8回までです。多数の接続元から試行が集中したときは、新しいブラウザでのログインに数秒の計算が加わります。
- 認証は `x-enmyaku-tick-token: <tick専用キー>`（`Authorization: Bearer` も可）。キーはサーバーが生成し、ログイン後のデスク「自動更新」で確認・再発行できます。このキーで他の API は使えません。
- 毎回、全時間足と直前に確定した足を確認して決済します。分析は5分ごとです。
- 重複実行は DB のロックで防ぎ、40秒以内の再実行は何もせず 200 を返します。失敗時は 503 / 504 です。
- `?src=backup` は予備タイマー用で、直近150秒に成功があれば何もしません。
- 決済は前回確認以降の1分足の高値・安値で判定します。同じ足で利確と損切の両方に届いた場合は損切です。決済はサーバーだけが行い、3分を超える空白のあとに足が取れないときは保留します。
- 毎分の取得は Yahoo を使い、Twelve Data は分析用（30分キャッシュ、1日700回まで）と障害時の代替に使います。

## スコープ外（v1）

- 実資金の**自動発注**（本口座の接続準備のみ実装・トグルはオフ固定）
- ペーパー取引 UI
- マルチペア
