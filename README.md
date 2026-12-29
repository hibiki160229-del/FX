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

OANDA JP の **REST** は Gold＋プロ＋NY残高¥25万が必要です。Gold を維持できない場合は **MT5標準API**（口座開設のみ・東京 TY3 スタンダード）を使います。クラウドアプリは Windows/VPS 上の Python ブリッジ（`bridge/mt5`）へインテントを渡し、MT5 が発注します。

| 名前 | 内容 |
|------|------|
| `MT5_BRIDGE_TOKEN` | ブリッジ認証（App Secrets と `bridge/mt5/config.env` で同一） |
| `MT5_SERVER_LABEL` | 表示用サーバー名（任意・既定 `OANDA-Japan-TY3`） |
| `MT5_DEFAULT_VOLUME` | 既定ロット（任意・既定 `0.01`） |
| `EXECUTION_BACKEND` | `mt5_bridge`（既定）または将来の `oanda_rest` |

**`AUTO_TRADE_HARD_OFF` はコード上 true** — 心拍・接続 UI のみ有効。実注文キューはハードオフ解除後です。Windows の起動は `bridge/mt5/start-bridge.bat`。手順は `bridge/mt5/README.md`。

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
| `POST /api/analysis/tick` | 期限到来時実行（keepalive） |
| `POST /api/analyze` | 手動再実行 |
| `GET /api/push/vapid` | Web Push 公開鍵 |
| `POST /api/push/subscribe` | 購読登録 |
| `POST /api/push/unsubscribe` | 購読解除 |
| `GET /api/signals/recent` | サーバー監視のお知らせ + 固定/浮動仮損益 |
| `POST /api/signals/tick` | シグナル監視 keepalive（`mtmOnly` で浮動/固定 PnL のみ） |
| `GET`/`PUT /api/paper` | レガシー耐久ペーパー口座（UI 非表示・新規自動発注なし） |
| `GET /api/broker/status` | 有効口座＋MT5ブリッジ状態（読み取り・`ordersEnabled: false`） |
| `GET`/`PUT /api/broker/mode` | 耐久な口座モード切替（自動売買はオンにしない） |
| `GET /api/desk/session` | デスク UI が解除済みか |
| `POST /api/desk/unlock` | `DESK_PASSWORD` をサーバーで照合し、httpOnly Cookie を発行 |
| `POST /api/broker/mt5/heartbeat` | ブリッジ心拍（`MT5_BRIDGE_TOKEN`） |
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

## 休止防止（無料・GitHub Actions）

Cursor アプリはアイドルで休止しうるため、GitHub Actions（`.github/workflows/keepalive.yml`）が **5分ごと（分オフセット付き cron）**に起こし、各 wake の中で最大約55分ブリッジします。最初のフル tick が HTTP 502/503/504、または応答なしのときは、コールド起動として数回やり直します。ブリッジが成功すると、同じ workflow が次の約55分ブリッジを `main` で起動します。GitHub の schedule が遅れても、閉じたままのお知らせ・決済・仮損益を続けます。手動の Run workflow は不要です。

- `POST /api/signals/tick` — シグナル監視＋固定/浮動仮損益＋プッシュ（約5分ごとに再実行）
- `POST /api/analysis/tick` — 常時分析の keepalive
- `POST /api/signals/tick` `{ "mtmOnly": true }` × 約30秒間隔 — 休止ブリッジ中のシグナル仮損益／TP・SL

**GitHub の硬制限:** `schedule` の最短は5分だが best-effort。負荷時（特に毎時ちょうど）は遅延し、キューされた実行は **落とされる**ことがある。このリポでは素の `*/5` が実測で中央値約60分ギャップだったため、cron を `:00` からずらし、wake 内 densify でギャップを埋める。成功したブリッジのあと、次の約55分ブリッジを自分で起動する。実行中のブリッジはキャンセルせず、次の wake は終わるまで待つ。

**重要:** keepalive が 401 `sign_in_required` のまま失敗していると、PCを閉じたあとのお知らせ／固定仮損益は止まります（履歴もサーバー側で増えません）。

公式ドキュメント（[Apps](https://cursor.com/docs/cloud-agent/apps)）では、Private アプリへのスクリプトアクセスは **次のヘッダだけ**です（`Authorization: Bearer` は `api.cursor.com` 用で、`*.apps.grok.bot` では使いません）:

```bash
# Private gate (platform) + dedicated app admin/keepalive (never reuse CURSOR_API_KEY as admin)
curl -H "x-cursor-app-token: $CURSOR_API_KEY" \
  -H "x-enmyaku-admin-token: $ENMYAKU_KEEPALIVE_TOKEN" \
  https://enmyaku.apps.grok.bot/api/signals/tick
```

Privileged tick routes (`/api/analyze`, `/api/analysis/tick`, `/api/signals/tick`, `DELETE /api/pnl/fixed`) **always** require a dedicated `ENMYAKU_ADMIN_TOKEN` / `ENMYAKU_KEEPALIVE_TOKEN` / `ANALYSIS_ADMIN_TOKEN` on the request (`x-enmyaku-admin-token`). Cursor identity alone is not enough. They fail closed when no dedicated secret is configured or the header is missing/wrong. `CURSOR_API_KEY` opens the private-app gate only (`x-cursor-app-token`) — it is not accepted as the app admin secret.

Desk read/write routes (notices, PnL, rules, paper, broker mode/status, push subscribe) require one of: that same dedicated admin/keepalive token, a verified Cursor identity (signed-in owner UI on private/team), or an httpOnly desk session cookie after `POST /api/desk/unlock`. The unlock route checks `DESK_PASSWORD` (App Secret) on the server only. Unauthenticated strangers cannot read or change shared trading state, cannot send push alerts, and cannot trigger OANDA status probes. MT5 bridge routes keep `MT5_BRIDGE_TOKEN` and do not use the browser password.

### セットアップ（推奨・キー不要）

1. Apps dashboard → **enmyaku** → **Access** → **Who can access** → **Public**  
2. Bind app secret `ENMYAKU_KEEPALIVE_TOKEN` (and set the same value in GitHub Actions secrets)  
3. GitHub Actions で `keepalive` を **Run workflow** → JSON に `"ok": true` を確認  

### Private のまま API キーで起こす場合

1. Dashboard → **API Keys** → **User** タブで、**アプリ所有者本人**の Personal API key を新規作成し、表示された値をそのままコピー（表のマスク値は不可）  
2. チーム利用時: Apps dashboard のチーム管理者設定で **Allow API keys opening apps** を **ON**（オフだと正しいキーでも 401）  
3. GitHub → FX → Settings → Secrets and variables → Actions → `CURSOR_API_KEY`（ゲート用）と、別値の `ENMYAKU_KEEPALIVE_TOKEN`（アプリ認可用）を設定（末尾改行なし）  
4. Actions → **keepalive** → **Run workflow** → `"ok": true`  

コード側の in-process `setInterval` だけでは、ホストがアイドル休止すると止まります。ブリッジが終わったあと次の schedule が数時間来ないと、閉じたままの更新は止まります。成功した keepalive が次の約55分ブリッジを起動するので、その空白をユーザー操作なしで埋めます。プラットフォーム公式の「ゲートを通らない内部 cron」はドキュメント上ありません。

## スコープ外（v1）

- 実資金の**自動発注**（本口座の接続準備のみ実装・トグルはオフ固定）
- ペーパー取引 UI
- マルチペア
