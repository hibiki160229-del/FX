# MT5 Python ブリッジ（マネーゲーム）

OANDA JP の **MT5標準API**（東京 TY3・スタンダードプラン）へ、クラウドアプリから注文インテントを橋渡しします。

- クラウド（Next.js）: インテントを DB にキュー
- このスクリプト（Windows PC / VPS）: ポーリング → MetaTrader5 で発注 → ack
- **自動売買はクラウド側 `AUTO_TRADE_HARD_OFF` が true の間は実行しません**（`executeOrders: false`）

## 前提

1. OANDA マイページで **東京サーバー MT5 FX スタンダード** サブアカウントを作成
2. Windows に [MetaTrader 5](https://www.metatrader5.com/) をインストールし、TY3 にログイン
3. 同じ Windows に Python 3.10+ と本ディレクトリの依存を入れる
4. クラウド App Secrets に `MT5_BRIDGE_TOKEN`（長いランダム文字列）を設定し、**同じ値**をこのブリッジにも設定
5. アプリが **Private** のままなら、オーナー本人の Cursor API キー／アプリ開放トークンを、keepalive と同じ手順で用意する（下の「Private ゲート」）

## セットアップ

```bat
cd bridge\mt5
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy config.example.env config.env
notepad config.env
```

`config.env` 例:

```
ENMYAKU_BASE_URL=https://enmyaku.apps.grok.bot
MT5_BRIDGE_TOKEN=（App Secrets と同じ）
ENMYAKU_APP_TOKEN=（オーナーの Cursor API キー。keepalive と同じ値）
MT5_LOGIN=（MT5 ログイン番号）
MT5_PASSWORD=（MT5 パスワード・ローカルのみ）
MT5_SERVER=OANDA-Japan-TY3
POLL_SECONDS=5
```

パスワードと `ENMYAKU_APP_TOKEN` は **ローカルの config.env のみ**。リポジトリやチャットに貼らないでください。値はログにも出しません。

## Private ゲート（keepalive と同じ）

マネーゲームは Private のままです。`*.apps.grok.bot` へスクリプトから入るときは、公式どおり **`x-cursor-app-token` だけ**がゲートを開けます（`Authorization: Bearer` は `api.cursor.com` 用で、このアプリ URL ではゲートを開けません）。

オーナーは keepalive と同じ手順でキーを用意します。

1. Dashboard → **API Keys** → **User** タブで、**アプリ所有者本人**の Personal API key を新規作成し、表示された値をそのままコピー（表のマスク値は不可）
2. チーム利用時: Apps dashboard のチーム管理者設定で **Allow API keys opening apps** を **ON**（オフだと正しいキーでもゲートで止まる）
3. コピーした値を、このディレクトリの gitignore 済み `config.env` の `ENMYAKU_APP_TOKEN` に書く（末尾の改行や空白は入れない）

ブリッジはすべてのリクエストに `x-cursor-app-token: <ENMYAKU_APP_TOKEN>` を付けます。これとは別に、クラウドの App Secrets と `config.env` の **`MT5_BRIDGE_TOKEN` も必須**です（`Authorization: Bearer`）。ゲート用キーをブリッジ認証の代わりには使いません。

心拍や intents の応答がサインイン HTML、または JSON の `sign_in_required` のときは、ブリッジのログにゲート失敗として出します。そのときは `ENMYAKU_APP_TOKEN`、キー開放の許可、Private のままかを確認してください。

## 起動

MT5 を起動した状態で:

```bat
.venv\Scripts\activate
python bridge.py
```

心拍がクラウドの「本口座設定 → MT5 ブリッジ」に反映されます。hard-off 中は注文を出さず、心拍と空ポーリングのみです。

## API

| メソッド | 経路 | 役割 |
|---------|------|------|
| `POST` | `/api/broker/mt5/heartbeat` | 心拍 |
| `GET` | `/api/broker/mt5/intents` | キュー取得（claim） |
| `POST` | `/api/broker/mt5/intents/{id}/ack` | 成功/失敗報告 |

認証（どちらも必須）:

- Private ゲート: `x-cursor-app-token: <ENMYAKU_APP_TOKEN>`（オーナーの Cursor API キー。keepalive と同じ）
- ブリッジ: `Authorization: Bearer <MT5_BRIDGE_TOKEN>`
