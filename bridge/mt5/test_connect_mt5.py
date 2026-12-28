#!/usr/bin/env python3
"""Mocked attach tests: running OANDA path only, never login/password/server."""

from __future__ import annotations

import sys
import tempfile
import types
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# bridge.py imports requests at module load. Tests do not call the cloud API.
if "requests" not in sys.modules:
    sys.modules["requests"] = types.ModuleType("requests")

import bridge  # noqa: E402


class FakeMt5:
    def __init__(
        self,
        *,
        succeed_paths: set[str] | None = None,
        login: int = 900384829,
        fail_error: tuple[int, str] = (-6, "Terminal: Authorization failed"),
    ):
        self.calls: list[tuple[tuple[object, ...], dict[str, object]]] = []
        self.succeed_paths = succeed_paths
        self.login = login
        self.fail_error = fail_error
        self.shutdown_calls = 0
        self._last_error = fail_error

    def initialize(self, *args: object, **kwargs: object) -> bool:
        self.calls.append((args, kwargs))
        if kwargs:
            self._last_error = (
                -7,
                "Unsupported authorization mode, OTP or certificate password needed.",
            )
            return False
        path = str(args[0]) if args else ""
        if self.succeed_paths is None:
            return True
        if path and path in self.succeed_paths:
            return True
        if not path and "" in self.succeed_paths:
            return True
        self._last_error = self.fail_error
        return False

    def last_error(self) -> tuple[int, str]:
        return self._last_error

    def account_info(self) -> SimpleNamespace:
        return SimpleNamespace(login=self.login, server="OANDA-Japan MT5 Live")

    def shutdown(self) -> None:
        self.shutdown_calls += 1


class ConnectMt5AttachTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self.terminal = Path(self._tmpdir.name) / "OANDA MetaTrader 5" / "terminal64.exe"
        self.terminal.parent.mkdir(parents=True)
        self.terminal.write_bytes(b"")
        self.path = str(self.terminal)
        self.other = str(Path(self._tmpdir.name) / "MetaTrader 5" / "terminal64.exe")
        Path(self.other).parent.mkdir(parents=True)
        Path(self.other).write_bytes(b"")

    def tearDown(self) -> None:
        self._tmpdir.cleanup()

    def _install(self, fake: FakeMt5) -> None:
        sys.modules["MetaTrader5"] = fake  # type: ignore[assignment]

    def test_attaches_with_running_path_and_never_sends_credentials(self) -> None:
        fake = FakeMt5(succeed_paths={self.path})
        self._install(fake)
        with (
            patch.object(bridge, "running_terminal_exes", return_value=([self.path], True)),
            patch.object(bridge, "configured_terminal_path", return_value=""),
            patch.object(bridge, "MT5_LOGIN", "900384829"),
            patch.object(bridge, "MT5_PASSWORD", "secret-password"),
            patch.object(bridge, "MT5_SERVER", "OANDA-Japan MT5 Live"),
        ):
            ok, note = bridge.connect_mt5()
        self.assertTrue(ok, note)
        self.assertIn("ok attach login=900384829", note)
        self.assertIn(self.path, note)
        self.assertEqual(fake.calls, [((self.path,), {})])
        self.assertEqual(fake.shutdown_calls, 0)

    def test_auth_failed_does_not_initialize_other_installed_terminal(self) -> None:
        fake = FakeMt5(succeed_paths=set())
        self._install(fake)
        with (
            patch.object(
                bridge,
                "running_terminal_exes",
                return_value=([self.path, self.other], True),
            ),
            patch.object(bridge, "configured_terminal_path", return_value=self.path),
            patch.object(bridge, "MT5_PASSWORD", "secret-password"),
            patch.object(bridge, "MT5_LOGIN", "900384829"),
            patch.object(bridge, "MT5_SERVER", "OANDA-Japan-TY3"),
            patch.object(bridge.time, "sleep", return_value=None),
        ):
            ok, note = bridge.connect_mt5()
        self.assertFalse(ok)
        self.assertIn("mt5 attach failed", note)
        self.assertIn("Authorization failed", note)
        self.assertEqual(fake.calls, [((self.path,), {})])
        self.assertGreaterEqual(fake.shutdown_calls, 1)
        self.assertTrue(bridge.attach_authorization_failed(note))
        joined = " ".join(str(call) for call in fake.calls)
        self.assertNotIn("secret-password", joined)
        self.assertNotIn(self.other, joined)
        self.assertNotIn("OANDA-Japan-TY3", joined)

    def test_configured_path_is_tried_when_process_query_fails(self) -> None:
        fake = FakeMt5(succeed_paths={self.path})
        self._install(fake)
        with (
            patch.object(bridge, "running_terminal_exes", return_value=([], False)),
            patch.object(bridge, "configured_terminal_path", return_value=self.path),
        ):
            ok, note = bridge.connect_mt5()
        self.assertTrue(ok, note)
        self.assertEqual(fake.calls[0], ((self.path,), {}))

    def test_ipc_timeout_retries_same_oanda_path_once(self) -> None:
        fake = FakeMt5(
            succeed_paths=set(),
            fail_error=(-10005, "IPC timeout"),
        )
        self._install(fake)
        with (
            patch.object(bridge, "running_terminal_exes", return_value=([self.path], True)),
            patch.object(bridge, "configured_terminal_path", return_value=self.path),
            patch.object(bridge.time, "sleep", return_value=None),
        ):
            ok, note = bridge.connect_mt5()
        self.assertFalse(ok)
        self.assertIn("IPC timeout", note)
        self.assertEqual(fake.calls, [((self.path,), {}), ((self.path,), {})])
        self.assertFalse(bridge.attach_authorization_failed(note))

    def test_does_not_attach_to_other_broker_when_oanda_is_not_running(self) -> None:
        fake = FakeMt5(succeed_paths={self.other})
        self._install(fake)
        with (
            patch.object(bridge, "running_terminal_exes", return_value=([self.other], True)),
            patch.object(bridge, "configured_terminal_path", return_value=""),
        ):
            ok, note = bridge.connect_mt5()
        self.assertFalse(ok)
        self.assertIn("OANDA MT5 is not running", note)
        self.assertEqual(fake.calls, [])


if __name__ == "__main__":
    unittest.main()
