"""Offline checks for the room test driver. No peer process, files or network."""
import io
import json
from pathlib import Path
import runpy
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch


Desktop = runpy.run_path(str(Path(__file__).with_name("peer-room-live.py")))["Desktop"]


def client(draft=None, **options):
    process = SimpleNamespace(stdin=io.StringIO())
    with patch("subprocess.Popen", return_value=process), patch("threading.Thread"):
        return Desktop(Mock(), Path("."), "isolated", "Example", draft, **options)


def status(**updates):
    return dict(event="status", mode="browse", phase="browse", overlay=False,
                rooms=[], rev=0, kind="", conflicts=[], self={"applied": 0}) | updates


def deliver(peer, *messages, **expect):
    for message in messages:
        peer.events.put(json.dumps(message))
    # Empty queue is an immediate test failure if an invalid event is ignored.
    peer.wait("synthetic response", lambda: bool(peer.state), timeout=0, **expect)


class RoomChecks(unittest.TestCase):
    def test_initial_choice(self):
        for draft, command in ((None, "browse"), ({"body": "合成"}, "host")):
            for opts in ({}, {"overlay": False}, {"overlay": True}):
                peer = client(draft, **opts)
                sent = json.loads(peer.proc.stdin.getvalue())
                self.assertEqual(sent["cmd"], command)
                self.assertEqual("overlay" in sent, "overlay" in opts)
                self.assertIs(sent.get("overlay"), opts.get("overlay"))

    def test_built_in(self):
        peer = client(internet=True)
        command = json.loads(peer.proc.stdin.getvalue())
        self.assertEqual(command, {"cmd": "browse", "internet": True, "directName": peer.name})
        deliver(peer, status(internet=True, inviteOnly=True))
        with self.assertRaisesRegex(AssertionError, "network scope"):
            deliver(client(internet=True), status())
        with self.assertRaises(AssertionError):
            deliver(client(internet=True), status(internet=True, inviteOnly=True, rooms=[{}]))
        with self.assertRaises(AssertionError):
            deliver(client(), status(exchangeCode="LA3-sample"))
        with self.assertRaises(AssertionError):
            client(overlay=True, internet=True)

    def test_scope_is_stable(self):
        for overlay in (True, False):
            deliver(client(overlay=overlay), status(overlay=overlay))
            with self.assertRaisesRegex(AssertionError, "network scope"):
                deliver(client(overlay=overlay), status(overlay=not overlay))
        with self.assertRaises(AssertionError):
            deliver(client(overlay=True), status(overlay=True, rooms=[{"code": "example"}]))

    def test_unconfirmed_guest(self):
        peer = client()
        deliver(peer, dict(event="history", entries=[]), status(phase="waiting"))
        self.assertEqual(peer.history, [])
        for event in ("draft", "change", "chunk", "history"):
            with self.assertRaisesRegex(AssertionError, "content before"):
                deliver(client(), dict(event=event, entries=[{}] if event == "history" else []))
        for field in ("draft", "entry", "bytes", "subject", "body"):
            with self.assertRaisesRegex(AssertionError, "content before"):
                deliver(client(), status(**{field: "sample"}))
        for values in (dict(rev=1), dict(kind="letter"), dict(conflicts=[{}])):
            with self.assertRaisesRegex(AssertionError, "metadata before"):
                deliver(client(), status(**values))

    def test_conflict_receipt(self):
        old = {"field": "正文", "local": "初稿", "remote": "建议"}
        new = old | {"local": "修改"}
        for comparison in (old, new):
            deliver(client({"body": "合成"}), status(conflicts=[comparison]), expected_conflict=(old, new))
        for message in (status(conflicts=[old]), status(conflicts=[new], self={"applied": 3})):
            with self.assertRaises(AssertionError):
                deliver(client({"body": "合成"}), message, expected_conflict=new)

    def test_rejection_does_not_log_contents(self):
        with self.assertRaises(RuntimeError) as failure:
            deliver(client(), dict(event="error", message="合成内容不可出现在日志"))
        self.assertNotIn("合成内容", str(failure.exception))


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Enable assertions for the room test driver")
    with patch("socket.socket", side_effect=AssertionError("offline only")), \
            patch("subprocess.Popen", side_effect=AssertionError("offline only")):
        unittest.main()
