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
import subprocess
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
# Kept for local config compatibility. Never passed to mt5.initialize:
# OANDA live accounts require OTP, and a password login returns
# (-7, 'Unsupported authorization mode, OTP or certificate password needed.').
MT5_PASSWORD = os.environ.get("MT5_PASSWORD", "").strip()
MT5_SERVER = os.environ.get("MT5_SERVER", "OANDA-Japan MT5 Live").strip()
MT5_PATH = (
    os.environ.get("MT5_PATH", "").strip()
    or os.environ.get("MT5_TERMINAL_PATH", "").strip()
)
POLL_SECONDS = max(2, int(os.environ.get("POLL_SECONDS", "5") or "5"))
HEARTBEAT_SECONDS = max(10, int(os.environ.get("HEARTBEAT_SECONDS", "30") or "30"))
BRIDGE_VERSION = os.environ.get("BRIDGE_VERSION", "1.0.2").strip()
ATTACH_RETRY_SLEEP = 2.0
# -6 is Terminal: Authorization failed. Path-only initialize still asks the
# terminal to authorize the saved account. Retrying that call repeats the
# failed authorization while the GUI session can stay logged in.
ATTACH_RETRY_CODES = {-10001, -10003, -10005}

# OANDA Japan ships a branded terminal. Auto-detect looks for generic
# MetaTrader 5 and can miss the already-logged-in OANDA window.
OANDA_TERMINAL_CANDIDATES = (
    r"C:\Program Files\OANDA MetaTrader 5\terminal64.exe",
    r"C:\Program Files\OANDA MetaTrader 5\terminal.exe",
    r"C:\Program Files (x86)\OANDA MetaTrader 5\terminal64.exe",
    r"C:\Program Files\MetaTrader 5\terminal64.exe",
)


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


def _norm_path(path: str) -> str:
    return os.path.normcase(os.path.abspath(path))


def configured_terminal_path() -> str:
    return (
        os.environ.get("MT5_PATH", "").strip().strip('"')
        or os.environ.get("MT5_TERMINAL_PATH", "").strip().strip('"')
        or MT5_PATH
    )


def _parse_executable_paths(text: str) -> list[str]:
    found: list[str] = []
    seen: set[str] = set()
    for raw in text.splitlines():
        line = raw.strip().strip('"')
        if not line:
            continue
        lower = line.lower()
        if lower in {"executablepath", "path"}:
            continue
        if lower.startswith("executablepath="):
            line = line.split("=", 1)[1].strip().strip('"')
        if not line.lower().endswith(("terminal64.exe", "terminal.exe")):
            continue
        key = _norm_path(line)
        if key in seen:
            continue
        seen.add(key)
        found.append(line)
    return found


def running_terminal_exes() -> tuple[list[str], bool]:
    """Paths of running MT5 terminals. Second value is True when the query ran."""
    if sys.platform != "win32":
        return [], False
    commands = (
        [
            "powershell",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_Process -Filter "
            "\"Name='terminal64.exe' OR Name='terminal.exe'\" | "
            "ForEach-Object { $_.ExecutablePath }",
        ],
        [
            "wmic",
            "process",
            "where",
            "name='terminal64.exe' or name='terminal.exe'",
            "get",
            "ExecutablePath",
            "/FORMAT:LIST",
        ],
    )
    for cmd in commands:
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            continue
        if proc.returncode != 0:
            continue
        return _parse_executable_paths(proc.stdout or ""), True
    return [], False


def default_terminal_paths() -> list[str]:
    roots: list[str] = []
    for key in ("PROGRAMFILES", "PROGRAMW6432", "PROGRAMFILES(X86)"):
        value = os.environ.get(key, "").strip()
        if value and value not in roots:
            roots.append(value)
    local = os.environ.get("LOCALAPPDATA", "").strip()
    if local:
        roots.append(str(Path(local) / "Programs"))

    names = (
        Path("OANDA MetaTrader 5") / "terminal64.exe",
        Path("OANDA MetaTrader 5") / "terminal.exe",
        Path("MetaTrader 5") / "terminal64.exe",
        Path("MetaTrader 5") / "terminal.exe",
    )
    found: list[str] = []
    for root in roots:
        for name in names:
            candidate = str(Path(root) / name)
            if Path(candidate).is_file():
                found.append(candidate)
    for candidate in OANDA_TERMINAL_CANDIDATES:
        if Path(candidate).is_file() and candidate not in found:
            found.append(candidate)
    return found


def _is_oanda_terminal(path: str) -> bool:
    return "oanda" in path.lower()


def attach_terminal_paths(
    running: list[str],
    query_ok: bool,
) -> list[str]:
    """Paths that may be attached. Never include a terminal that is not running
    when the process list is known: initialize(path) launches a second terminal
    and that launch can break the already-logged-in OANDA session.
    """
    configured = configured_terminal_path()
    running_keys = {_norm_path(p) for p in running}

    if query_ok and running:
        if configured and _norm_path(configured) in running_keys:
            return [configured]
        oanda = [p for p in running if _is_oanda_terminal(p)]
        return oanda

    # Process query failed. Try one OANDA path only. Do not walk every
    # installed MetaTrader 5; that starts another broker terminal.
    for path in (configured, *OANDA_TERMINAL_CANDIDATES, *default_terminal_paths()):
        cleaned = path.strip().strip('"')
        if cleaned and _is_oanda_terminal(cleaned) and Path(cleaned).is_file():
            return [cleaned]
    return []


def _logged_in_note(mt5: Any, path: str | None) -> tuple[bool, str]:
    info = mt5.account_info()
    login = int(getattr(info, "login", 0) or 0) if info is not None else 0
    server = str(getattr(info, "server", "") or "") if info is not None else ""
    where = path or "auto"
    if login <= 0:
        return False, (
            f"attached to {where} but MT5 is not logged in. "
            "Log in on the terminal (OTP) first. Python will not re-login."
        )
    note = f"ok attach login={login} server={server} path={where}"
    if MT5_LOGIN.isdigit() and int(MT5_LOGIN) != login:
        note += f" (config MT5_LOGIN={MT5_LOGIN} differs)"
    return True, note


def _shutdown_mt5(mt5: Any) -> None:
    try:
        mt5.shutdown()
    except Exception:
        pass


def _error_code(err: object) -> int | None:
    if isinstance(err, tuple) and err:
        try:
            return int(err[0])
        except (TypeError, ValueError):
            return None
    return None


def attach_authorization_failed(note: str) -> bool:
    """True when the terminal rejected account authorization."""
    return "Authorization failed" in note or "(-6," in note


def _attach_running_path(mt5: Any, path: str) -> tuple[bool, str, int | None]:
    """Attach with path only. Always shutdown after a failed attempt."""
    if mt5.initialize(path):
        ok, note = _logged_in_note(mt5, path)
        if ok:
            return True, note, None
        _shutdown_mt5(mt5)
        return False, note, None
    err = mt5.last_error()
    _shutdown_mt5(mt5)
    return False, f"initialize(path={path}) failed: {err}", _error_code(err)


def connect_mt5() -> tuple[bool, str]:
    try:
        import MetaTrader5 as mt5  # type: ignore
    except ImportError:
        return False, "MetaTrader5 package missing (Windows + pip install MetaTrader5)"

    # Attach to the running OANDA terminal. Do not pass login/password/server.
    # initialize(path) still waits for trading-account authorization and, when
    # password is omitted, applies the password saved in the terminal. A GUI
    # login does not by itself make that call succeed. -6 means the terminal
    # rejected that authorization. Do not retry -6: each retry asks again.
    running, query_ok = running_terminal_exes()
    paths = attach_terminal_paths(running, query_ok)
    if not paths:
        running_note = ", ".join(running) if running else "none"
        return False, (
            "OANDA MT5 is not running. Start only "
            r"C:\Program Files\OANDA MetaTrader 5\terminal64.exe, "
            "log in with OTP, close other MT5 terminals, then rerun. "
            f"Running terminals: {running_note}. Python will not re-login."
        )

    attempts: list[str] = []
    for path in paths:
        for attempt in range(2):
            ok, note, code = _attach_running_path(mt5, path)
            if ok:
                return True, note
            attempts.append(note if attempt == 0 else f"retry: {note}")
            if code not in ATTACH_RETRY_CODES or attempt == 1:
                break
            time.sleep(ATTACH_RETRY_SLEEP)

    detail = "; ".join(attempts) if attempts else "no terminal path found"
    hint = (
        "GUI login is not enough: initialize still authorizes the saved terminal "
        "account, and -6 means that authorization failed. Stop this bridge. "
        "Fully exit OANDA MT5, start only "
        r"C:\Program Files\OANDA MetaTrader 5\terminal64.exe, "
        "log in with OTP, and confirm the Journal shows authorized on "
        "OANDA-Japan MT5 Live before starting the bridge once. "
        "This bridge does not send login/password and does not retry -6."
    )
    return False, f"mt5 attach failed: {detail}. {hint}"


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
    # After -6, do not call initialize again until this process is restarted.
    mt5_auth_hold = (not mt5_ok) and attach_authorization_failed(mt5_note)

    last_hb = 0.0
    last_mt5_try = time.time()
    while True:
        now = time.time()
        try:
            if (
                not mt5_ok
                and not mt5_auth_hold
                and now - last_mt5_try >= HEARTBEAT_SECONDS
            ):
                mt5_ok, mt5_note = connect_mt5()
                last_mt5_try = now
                mt5_auth_hold = (not mt5_ok) and attach_authorization_failed(mt5_note)
                print(f"mt5: connected={mt5_ok} ({mt5_note})")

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

            if not mt5_ok and not mt5_auth_hold:
                mt5_ok, mt5_note = connect_mt5()
                mt5_auth_hold = (not mt5_ok) and attach_authorization_failed(mt5_note)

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
