# MT5 Python ブリッジ（マネーゲーム）

OANDA JP の **MT5標準API**（東京 TY3・スタンダードプラン）へ、クラウドアプリから注文インテントを橋渡しします。

- クラウド（Next.js）: インテントを DB にキュー
- このスクリプト（Windows PC / VPS）: ポーリング → MetaTrader5 で発注 → ack
- **自動売買はクラウド側 `AUTO_TRADE_HARD_OFF` が true の間は実行しません**（`executeOrders: false`）

## 前提

1. OANDA マイページで **東京サーバー MT5 FX スタンダード** サブアカウントを作成
2. Windows に [MetaTrader 5](https://www.metatrader5.com/) をインストールし、**ブリッジ起動前に MT5 へログイン済み**にする（口座番号とサーバーが表示されている状態）
3. 同じ Windows に Python 3.10+ と本ディレクトリの依存を入れる
4. クラウド App Secrets に `MT5_BRIDGE_TOKEN`（長いランダム文字列）を設定し、**同じ値**をこのブリッジにも設定
5. アプリが **Private** のままなら、オーナー本人の Cursor API キー／アプリ開放トークンを、keepalive と同じヘッダーで渡す（下の「Private ゲート」）

OANDA の本番 MT5 はログインのたびに OTP が必要です。Python の `MetaTrader5` は OTP を渡せないので、先に GUI でログインします。`login` / `password` / `server` は `mt5.initialize` に渡しません。渡すと `(-7, 'Unsupported authorization mode, OTP or certificate password needed.')` になります。GUI ログインのあとでも、`initialize` は端末側の口座認可を待ちます。

`#119` のあとでも同じ -7 が出た理由:

1. `connect_mt5` は資格情報なしの `mt5.initialize()` のあと、失敗すると login / password / server で再試行していた。`MT5_SERVER` には常に既定値があるので、この再試行は必ず走る。表示されるエラーは再試行側の -7 だけで、最初の接続エラーは消える。
2. 引数なしの `initialize()` は汎用の MetaTrader 5 を探す。OANDA 版の既定場所は `C:\Program Files\OANDA MetaTrader 5\terminal64.exe` で、起動中のログイン済みウィンドウに付かないことがある。公式仕様では login を省略しても「最後の口座」と端末に保存されたパスワードで認可する。本番口座ではそれが OTP なしの再ログインになり、-7 になり得る。

そのためブリッジは、**いま起動している OANDA の** `terminal64.exe` へ **パスだけ**渡して接続します。`login` / `password` / `server` は渡しません。起動していない別ブローカーの MetaTrader 5 には `initialize` しません。

パスだけ渡しても、公式の `initialize` は取引口座の認可が終わるまで戻りません。パスワードを省略すると、端末に保存されたパスワードが使われます。GUI に口座とチャートが出ていても、この認可が失敗すると `(-6, 'Terminal: Authorization failed')` になります。同じ PC で一度 `connected=True` になったあと、OANDA のパスだけを試しても -6 が続くのはこのためです。別の MT5 を閉じても、この認可失敗は残ります。-6 のときは同じ `initialize` を繰り返さないでください。繰り返すと、保存口座への認可失敗をもう一度端末に頼みます。

パスの調べ方: デスクトップの MT5 アイコンを右クリック → 「ファイルの場所を開く」→ そのフォルダの `terminal64.exe`。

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
MT5_LOGIN=（MT5 ログイン番号。接続確認用。initialize には渡さない）
MT5_PASSWORD=（使わない。OTP 口座では Python から再ログインしない）
MT5_SERVER=OANDA-Japan MT5 Live
MT5_PATH=C:\Program Files\OANDA MetaTrader 5\terminal64.exe
POLL_SECONDS=5
```

パスワードと `ENMYAKU_APP_TOKEN` は **ローカルの config.env のみ**。リポジトリやチャットに貼らないでください。値はログにも出しません。`MT5_PATH` が違う場所なら、起動中ターミナルの `terminal64.exe` に合わせてください。

## Private ゲート（keepalive と同じ）

マネーゲームは Private のままです。`*.apps.grok.bot` へスクリプトから入るときは、公式どおり **`x-cursor-app-token` だけ**がゲートを開けます（`Authorization: Bearer` は `api.cursor.com` 用で、このアプリ URL ではゲートを開けません）。

ブリッジはすべてのリクエストに `x-cursor-app-token: <ENMYAKU_APP_TOKEN>` を付けます。これとは別に、クラウドの App Secrets と `config.env` の **`MT5_BRIDGE_TOKEN` も必須**です（`Authorization: Bearer`）。ゲート用キーをブリッジ認証の代わりには使いません。チームでは Apps dashboard の **Allow API keys opening apps** がオフだと、正しいキーでもゲートで止まります。

心拍や intents の応答がサインイン HTML、または JSON の `sign_in_required` のときは、ブリッジのログにゲート失敗として出します。そのときは `ENMYAKU_APP_TOKEN`、キー開放の許可、Private のままかを確認してください。

心拍が HTTP 403 で `{"error":"missing_permission","message":"..."}` を返したときは、ブリッジはその **message をそのまま**ログに出します。これはトークン未設定ではありません。`ENMYAKU_APP_TOKEN` は送られています。サーバー本文の例:

```
This API key does not have the Open apps permission. Create a key from the app's page in Cursor.
```

この 403 は `/api/broker/mt5/heartbeat` のアプリコードではなく、Private ゲートがキーの Open apps 権限を拒否したときに返します。ブリッジや心拍ルートの変更では権限は付きません。公式ドキュメントでは、Public アプリはサインインもキーも不要です。Private のままなら、Open apps 権限のあるキーが必要です。応答本文は「アプリのページからキーを作れ」と書いていますが、この利用者の実行では Grok Build キーに All permissions を付けても同じ 403 が返り、アプリページのメニューにキー作成ボタンはありませんでした。ダッシュボードに表示されていない手順は、ここでは案内しません。アプリの公開範囲は変えません。MT5 の `-6` とは別件です。

## 起動

MT5 を起動し、**すでにログインした状態**で（口座番号と `OANDA-Japan MT5 Live` が見えていること）:

Windows では `bridge\mt5\start-bridge.bat` をダブルクリックします。このファイルは自分のフォルダへ移動し、`.venv\Scripts\python.exe` で `bridge.py` を起動します。秘密値はファイルに書かず、画面にも出しません。初回だけ `.venv` が無ければ作り、`config.env` が無ければ止まります。コードを取り込むときは、その前に一度だけ:

```bat
cd C:\Users\hibiki\FX
git pull
```

同じ起動をコマンドで行う場合:

```bat
cd /d C:\Users\hibiki\FX\bridge\mt5
start-bridge.bat
```

成功時の先頭付近は `mt5: connected=True (ok attach login=… server=… path=…)` です。`connected=False` で `-6 Authorization failed` のときは、ブリッジを止めます。OANDA MT5 を完全に終了し、タスクマネージャーに `terminal64.exe` とブリッジの `python` が残っていないことを確認します。`C:\Program Files\OANDA MetaTrader 5\terminal64.exe` だけを起動し、OTP でログインします。ジャーナルに `authorized on OANDA-Japan MT5 Live` が出て、右下の通信が動いていることを確認してから、ブリッジを一度だけ起動します。GUI に口座番号が出ているだけでは足りません。Python はパスワードを送りません。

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
