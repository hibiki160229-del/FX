#!/usr/bin/env python3
"""
Enmyaku / マネーゲーム — OANDA JP MT5 Python bridge.

Polls the cloud intent API and places/cancels via MetaTrader5 on Windows.
Respects cloud executeOrders / AUTO_TRADE_HARD_OFF — never fires when false.

Usage (Windows, MT5 running):
  python bridge.py
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path
from typing import Any

try:
    import requests
except ImportError:
    print("Install deps: pip install -r requirements.txt", file=sys.stderr)
    raise

ROOT = Path(__file__).resolve().parent
CONFIG_PATH = ROOT / "config.env"


def load_env_file(path: Path) -> None:
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        key, _, val = s.partition("=")
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


load_env_file(CONFIG_PATH)

BASE_URL = os.environ.get("ENMYAKU_BASE_URL", "").rstrip("/")
TOKEN = os.environ.get("MT5_BRIDGE_TOKEN", "").strip()
# Private-app gate (same Cursor API key keepalive sends as x-cursor-app-token).
APP_TOKEN = os.environ.get("ENMYAKU_APP_TOKEN", "").strip()
MT5_LOGIN = os.environ.get("MT5_LOGIN", "").strip()
MT5_PASSWORD = os.environ.get("MT5_PASSWORD", "").strip()
MT5_SERVER = os.environ.get("MT5_SERVER", "OANDA-Japan-TY3").strip()
POLL_SECONDS = max(2, int(os.environ.get("POLL_SECONDS", "5") or "5"))
HEARTBEAT_SECONDS = max(10, int(os.environ.get("HEARTBEAT_SECONDS", "30") or "30"))
BRIDGE_VERSION = os.environ.get("BRIDGE_VERSION", "1.0.0").strip()


def headers() -> dict[str, str]:
    h = {
        "Authorization": f"Bearer {TOKEN}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    h["x-cursor-app-token"] = APP_TOKEN
    return h


def api(method: str, path: str, **kwargs: Any) -> requests.Response:
    url = f"{BASE_URL}{path}"
    return requests.request(method, url, headers=headers(), timeout=30, **kwargs)


def is_sign_in_html(r: requests.Response) -> bool:
    """True when the private-app gate returned a sign-in HTML page instead of JSON."""
    ctype = (r.headers.get("Content-Type") or "").lower()
    if "text/html" in ctype:
        return True
    head = (r.text or "")[:1200].lower()
    return (
        "<!doctype" in head
        or "<html" in head
        or "an app made with grok build" in head
        or "open this app" in head
    )


def response_json_object(r: requests.Response) -> dict[str, Any] | None:
    try:
        data = r.json()
    except ValueError:
        return None
    return data if isinstance(data, dict) else None


def is_sign_in_json(r: requests.Response) -> bool:
    data = response_json_object(r)
    return data is not None and data.get("error") == "sign_in_required"


class MissingPermissionError(RuntimeError):
    """HTTP 403 missing_permission — print the server message as-is."""


def missing_permission_server_message(r: requests.Response) -> str | None:
    """Exact server message for HTTP 403 missing_permission, else None.

    Does not treat this as a missing token. The key was accepted enough to
    return this JSON; the gate refused Open apps permission.
    """
    if r.status_code != 403:
        return None
    data = response_json_object(r)
    if data is None or data.get("error") != "missing_permission":
        return None
    msg = data.get("message")
    if isinstance(msg, str) and msg:
        return msg
    return None


def gate_error_message(label: str, r: requests.Response) -> str:
    return (
        f"{label}: private gate blocked the bridge (HTTP {r.status_code}, "
        "sign-in page / sign_in_required). "
        "Set ENMYAKU_APP_TOKEN in config.env to your Cursor API key "
        "(same x-cursor-app-token header as keepalive). "
        "MT5_BRIDGE_TOKEN Bearer is still required. "
        "Allow API keys opening apps must be ON for a private app."
    )


def raise_if_gate_blocked(r: requests.Response, label: str) -> None:
    perm = missing_permission_server_message(r)
    if perm is not None:
        raise MissingPermissionError(perm)
    if is_sign_in_html(r) or is_sign_in_json(r):
        raise RuntimeError(gate_error_message(label, r))


def read_json(r: requests.Response, label: str) -> dict[str, Any]:
    raise_if_gate_blocked(r, label)
    r.raise_for_status()
    try:
        data = r.json()
    except ValueError as e:
        raise RuntimeError(
            f"{label}: response was not JSON (HTTP {r.status_code}, "
            f"content-type={r.headers.get('Content-Type', '')})"
        ) from e
    if not isinstance(data, dict):
        raise RuntimeError(f"{label}: expected a JSON object")
    return data


def connect_mt5() -> tuple[bool, str]:
    try:
        import MetaTrader5 as mt5  # type: ignore
    except ImportError:
        return False, "MetaTrader5 package missing (Windows + pip install MetaTrader5)"

    # Attach to the running terminal that is already logged in. Passing
    # login/password/server first fails on OTP / certificate accounts with
    # (-7, 'Unsupported authorization mode, OTP or certificate password needed.').
    if mt5.initialize():
        return True, "ok"
    attach_err = mt5.last_error()

    login = int(MT5_LOGIN) if MT5_LOGIN.isdigit() else None
    kwargs: dict[str, Any] = {}
    if login is not None:
        kwargs["login"] = login
    if MT5_PASSWORD:
        kwargs["password"] = MT5_PASSWORD
    if MT5_SERVER:
        kwargs["server"] = MT5_SERVER

    if not kwargs:
        return False, f"mt5.initialize failed: {attach_err}"

    if not mt5.initialize(**kwargs):
        err = mt5.last_error()
        return False, f"mt5.initialize failed: {err}"
    return True, "ok"


def place_market(intent: dict[str, Any]) -> tuple[bool, str | None, str]:
    try:
        import MetaTrader5 as mt5  # type: ignore
    except ImportError:
        return False, None, "MetaTrader5 not available"

    symbol = str(intent.get("symbol") or "USDJPY")
    side = str(intent.get("side") or "").lower()
    volume = float(intent.get("volume") or 0.01)
    if not mt5.symbol_select(symbol, True):
        return False, None, f"symbol_select failed: {symbol}"

    tick = mt5.symbol_info_tick(symbol)
    if tick is None:
        return False, None, "no tick"

    order_type = mt5.ORDER_TYPE_BUY if side == "buy" else mt5.ORDER_TYPE_SELL
    price = tick.ask if side == "buy" else tick.bid
    request: dict[str, Any] = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": symbol,
        "volume": volume,
        "type": order_type,
        "price": price,
        "deviation": 20,
        "magic": 160229,
        "comment": f"enmyaku:{intent.get('id', '')[:8]}",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_IOC,
    }
    tp = intent.get("takeProfit")
    sl = intent.get("stopLoss")
    if isinstance(tp, (int, float)) and tp > 0:
        request["tp"] = float(tp)
    if isinstance(sl, (int, float)) and sl > 0:
        request["sl"] = float(sl)

    result = mt5.order_send(request)
    if result is None:
        return False, None, f"order_send None: {mt5.last_error()}"
    if result.retcode != mt5.TRADE_RETCODE_DONE:
        return False, str(result.order or ""), f"retcode={result.retcode} {result.comment}"
    return True, str(result.order), "done"


def send_heartbeat(connected: bool, note: str) -> dict[str, Any]:
    payload = {
        "bridgeVersion": BRIDGE_VERSION,
        "mt5Login": MT5_LOGIN,
        "mt5Server": MT5_SERVER,
        "connected": connected,
        "noteJa": note,
    }
    r = api("POST", "/api/broker/mt5/heartbeat", data=json.dumps(payload))
    return read_json(r, "heartbeat")


def poll_intents() -> dict[str, Any]:
    r = api("GET", "/api/broker/mt5/intents?limit=10")
    return read_json(r, "intents")


def ack(intent_id: str, ok: bool, order_id: str | None, note: str) -> None:
    body = {"ok": ok, "mt5OrderId": order_id, "bridgeNote": note}
    r = api("POST", f"/api/broker/mt5/intents/{intent_id}/ack", data=json.dumps(body))
    perm = missing_permission_server_message(r)
    if perm is not None:
        print(perm, file=sys.stderr)
        return
    if is_sign_in_html(r) or is_sign_in_json(r):
        print(gate_error_message("ack", r), file=sys.stderr)
        return
    if r.status_code >= 400:
        print(f"ack failed {r.status_code}: {r.text[:800]}", file=sys.stderr)


def main() -> int:
    if not BASE_URL or not TOKEN:
        print(
            "Set ENMYAKU_BASE_URL and MT5_BRIDGE_TOKEN in config.env",
            file=sys.stderr,
        )
        return 1
    if not APP_TOKEN:
        print(
            "Set ENMYAKU_APP_TOKEN in config.env "
            "(Cursor API key / app access token, same as keepalive "
            "x-cursor-app-token). MT5_BRIDGE_TOKEN is still required.",
            file=sys.stderr,
        )
        return 1

    print(f"bridge start base={BASE_URL} server={MT5_SERVER} appGate=on")
    mt5_ok, mt5_note = connect_mt5()
    print(f"mt5: connected={mt5_ok} ({mt5_note})")

    last_hb = 0.0
    while True:
        now = time.time()
        try:
            if now - last_hb >= HEARTBEAT_SECONDS:
                hb = send_heartbeat(mt5_ok, mt5_note if mt5_ok else f"待機: {mt5_note}")
                last_hb = now
                exec_ok = bool(hb.get("executeOrders"))
                print(
                    f"heartbeat ok hardOff={hb.get('autoTradeHardOff')} "
                    f"executeOrders={exec_ok}"
                )

            data = poll_intents()
            execute = bool(data.get("executeOrders"))
            intents = data.get("intents") or []
            if not execute:
                if intents:
                    print(
                        "cloud hard-off: refusing to execute "
                        f"{len(intents)} claimed intent(s); acking failed"
                    )
                    for intent in intents:
                        ack(
                            str(intent["id"]),
                            False,
                            None,
                            "refused: cloud auto-trade hard-off",
                        )
                time.sleep(POLL_SECONDS)
                continue

            if not mt5_ok:
                mt5_ok, mt5_note = connect_mt5()

            for intent in intents:
                iid = str(intent.get("id") or "")
                action = str(intent.get("action") or "")
                if action != "place_market":
                    ack(iid, False, None, f"unsupported action: {action}")
                    continue
                if not mt5_ok:
                    ack(iid, False, None, mt5_note)
                    continue
                ok, order_id, note = place_market(intent)
                ack(iid, ok, order_id, note)
                print(f"intent {iid[:8]}… ok={ok} {note}")
        except MissingPermissionError as e:
            print(str(e), file=sys.stderr)
        except requests.HTTPError as e:
            print(f"HTTP error: {e} body={getattr(e.response, 'text', '')}", file=sys.stderr)
        except requests.RequestException as e:
            print(f"network error: {e}", file=sys.stderr)
        except Exception as e:  # noqa: BLE001 — keep loop alive
            print(f"error: {e}", file=sys.stderr)

        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    raise SystemExit(main())
