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

## OANDA デモ（任意・ソフト非推奨）

日本向け OANDA 口座では REST に Pro + Gold + 残高条件が必要な場合があり、**必須ではありません。** トークンがある場合のみ任意の追加ソースとして残しています。

| 名前 | 内容 |
|------|------|
| `OANDA_API_TOKEN` | Practice 用 Personal Access Token（任意） |
| `OANDA_ACCOUNT_ID` | Practice 口座 ID（任意） |

Cursor クライアントまたは [App Secrets](https://cursor.com/dashboard/apps/security/secrets) で追加可能。**チャットにトークンを貼らないでください。**

未設定でも Yahoo ライブでそのまま動作します。

## OANDA 本口座（接続準備・自動発注オフ）

実資金の **本口座** 接続設定のみ。デスクの「本口座設定」で状態確認できます。**自動売買トグルはロックオフ**で、このパスでは注文 API を呼びません。

| 名前 | 内容 |
|------|------|
| `OANDA_LIVE_API_TOKEN` | fxTrade **live** Personal Access Token |
| `OANDA_LIVE_ACCOUNT_ID` | 本口座 ID |
| `LIVE_BUDGET_JPY` | 予算目安（任意・非シークレット、既定 `200000`） |
| `LIVE_LOT_JPY` | 1ロット換算円（任意・非シークレット、既定 `30000`） |

Practice 用の `OANDA_API_TOKEN` / `OANDA_ACCOUNT_ID` とは別です。App Secrets に bind 後、値が入れば接続プローブ（口座 summary の読み取り）が動きます。残高などの機微値は公開 JSON に出しません。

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
| `GET /api/broker/status` | 本口座接続準備（読み取りプローブ・`ordersEnabled: false`） |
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

Cursor アプリはアイドルで休止しうるため、GitHub Actions（`.github/workflows/keepalive.yml`）が **5分ごと（分オフセット付き cron）**に起こし、各 wake の中で最大約55分ブリッジします。

- `POST /api/signals/tick` — シグナル監視＋固定/浮動仮損益＋プッシュ（約5分ごとに再実行）
- `POST /api/analysis/tick` — 常時分析の keepalive
- `POST /api/signals/tick` `{ "mtmOnly": true }` × 約30秒間隔 — 休止ブリッジ中のシグナル仮損益／TP・SL

**GitHub の硬制限:** `schedule` の最短は5分だが best-effort。負荷時（特に毎時ちょうど）は遅延し、キューされた実行は **落とされる**ことがある。このリポでは素の `*/5` が実測で中央値約60分ギャップだったため、cron を `:00` からずらし、wake 内 densify でギャップを埋める。新しい wake が来たら concurrency で古いブリッジをキャンセルする。

**重要:** keepalive が 401 `sign_in_required` のまま失敗していると、PCを閉じたあとのお知らせ／固定仮損益は止まります（履歴もサーバー側で増えません）。

公式ドキュメント（[Apps](https://cursor.com/docs/cloud-agent/apps)）では、Private アプリへのスクリプトアクセスは **次のヘッダだけ**です（`Authorization: Bearer` は `api.cursor.com` 用で、`*.apps.grok.bot` では使いません）:

```bash
# Private gate (platform) + dedicated app admin/keepalive (never reuse CURSOR_API_KEY as admin)
curl -H "x-cursor-app-token: $CURSOR_API_KEY" \
  -H "x-enmyaku-admin-token: $ENMYAKU_KEEPALIVE_TOKEN" \
  https://enmyaku.apps.grok.bot/api/signals/tick
```

Privileged routes (`/api/analyze`, `/api/analysis/tick`, `/api/signals/tick`, `/api/signals/notice`) **always** require a dedicated `ENMYAKU_ADMIN_TOKEN` / `ENMYAKU_KEEPALIVE_TOKEN` / `ANALYSIS_ADMIN_TOKEN` on the request (`x-enmyaku-admin-token`). Cursor identity alone is not enough. They fail closed when no dedicated secret is configured or the header is missing/wrong. `CURSOR_API_KEY` opens the private-app gate only (`x-cursor-app-token`) — it is not accepted as the app admin secret.

### セットアップ（推奨・キー不要）

1. Apps dashboard → **enmyaku** → **Access** → **Who can access** → **Public**  
2. Bind app secret `ENMYAKU_KEEPALIVE_TOKEN` (and set the same value in GitHub Actions secrets)  
3. GitHub Actions で `keepalive` を **Run workflow** → JSON に `"ok": true` を確認  

### Private のまま API キーで起こす場合

1. Dashboard → **API Keys** → **User** タブで、**アプリ所有者本人**の Personal API key を新規作成し、表示された値をそのままコピー（表のマスク値は不可）  
2. チーム利用時: Apps dashboard のチーム管理者設定で **Allow API keys opening apps** を **ON**（オフだと正しいキーでも 401）  
3. GitHub → FX → Settings → Secrets and variables → Actions → `CURSOR_API_KEY`（ゲート用）と、別値の `ENMYAKU_KEEPALIVE_TOKEN`（アプリ認可用）を設定（末尾改行なし）  
4. Actions → **keepalive** → **Run workflow** → `"ok": true`  

コード側の in-process `setInterval` だけでは、ホストがアイドル休止すると止まります。プラットフォーム公式の「ゲートを通らない内部 cron」はドキュメント上ありません。

## スコープ外（v1）

- 実資金の**自動発注**（本口座の接続準備のみ実装・トグルはオフ固定）
- ペーパー取引 UI
- マルチペア
