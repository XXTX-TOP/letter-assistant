"""Synthetic CLI contract checks. Never build or launch a probe here."""
import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
cli = runpy.run_path(str(HERE / "run.py"))["main"]
mod = cli.__globals__
report = runpy.run_path(str(HERE / "report.py"))["main"]
fixture = runpy.run_path(str(HERE / "test_report.py"))["fixture"]


class RunTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.base = self.root / "baseline"
        self.base.mkdir()
        self.out = self.root / "results"
        self.event = self.root / "event.json"
        repo = dict(id=1494600358, full_name=mod["REPO"])
        self.pr = dict(user=dict(id=69441812), number=12, base=dict(repo=repo, sha="a"*40, ref="main"),
                       head=dict(repo=repo.copy(), sha="c"*40))
        self.env = dict(GITHUB_ACTIONS="true", GITHUB_REPOSITORY_ID="1494600358",
                        GITHUB_REPOSITORY=mod["REPO"], GITHUB_BASE_REF="main", GITHUB_ACTOR_ID="69441812",
                        GITHUB_ACTOR="XXTX-TOP", GITHUB_TRIGGERING_ACTOR="XXTX-TOP",
                        GITHUB_REF="refs/pull/12/merge", GITHUB_SHA="b"*40, GITHUB_EVENT_PATH=str(self.event),
                        GITHUB_EVENT_NAME="pull_request", RUNNER_OS="macOS", RUNNER_ARCH="ARM64",
                        RUNNER_NAME=mod["RUNNERS"]["vm01"], RUNNER_ENVIRONMENT="self-hosted",
                        LETTER_MAC_ISOLATED="1")
        self.parents = ["a"*40, "c"*40]
        self.uuid = "12345678-1234-4321-8123-123456789abc"
        self.source = self.root / "fixture"
        self.order = []

    def capture(self, *cmd, cwd=None):
        if cmd[0] == "git":
            if cmd[-1] == "--show-toplevel":
                return str(cwd)
            if cmd[-1] == "HEAD":
                return "a"*40 if cwd == self.base else "b"*40
            if "status" in cmd:
                return ""
            return "\n".join("parent " + s for s in self.parents)
        return {"hw.model": "VirtualMac2,1", "IOPlatformExpertDevice": f'"IOPlatformUUID" = "{self.uuid}"',
                "hw.logicalcpu": "6", "hw.memsize": str(2**34), "-productVersion": "26.2",
                "-buildVersion": "26B99"}[cmd[-1]]

    def prepare_stub(self, root, base, work, meta):
        (work / "probe").write_bytes(b"fixture")
        (work / "appkit.js").write_bytes(b"script")
        for side in ("base", "candidate"):
            (work / side).mkdir()
            (work / side / "LetterAssistant.html").write_text(side)

    def measure(self, cmd, resource):
        exe, html, js, raw = cmd
        self.assertEqual(js.name, "appkit.js")
        self.assertEqual(exe.parent, html.parent.parent)
        self.order.append(html.parent.name)
        data = json.loads((self.source / raw.name).read_text())
        data["draft"] = "private content"
        raw.write_text(json.dumps(data))
        resource.write_bytes((self.source / resource.name).read_bytes())

    def execute(self, command, root, timeout):
        self.assertEqual(command[2], HERE / "report.py")
        self.assertEqual(report(list(map(str, command[3:]))), 0)

    def invoke(self, role="vm01", smoke=False):
        self.event.write_text(json.dumps(dict(number=12, repository=self.pr["base"]["repo"], pull_request=self.pr)))
        with patch.dict(os.environ, self.env, clear=True), patch("sys.platform", "darwin"), \
                patch("platform.machine", return_value="arm64"), patch.object(Path, "cwd", return_value=HERE.parents[2]), \
                patch.dict(mod, capture=self.capture, prepare=self.prepare_stub, measure=self.measure,
                           execute=self.execute), contextlib.redirect_stdout(io.StringIO()), \
                contextlib.redirect_stderr(io.StringIO()):
            return cli(["--base", str(self.base), "--role", role, "--out", str(self.out)]
                       + (["--smoke"] if smoke else []))

    def test_probe_diagnostics(self):
        for message in ("PreviewProbe exit 4", "PreviewProbe timeout"):
            self.assertEqual(mod["safe_failure"](RuntimeError(message)), message)
        for message in ("PreviewProbe exit 4 private", "PreviewProbe exit 4\nprivate", "private"):
            self.assertEqual(mod["safe_failure"](RuntimeError(message)), "RuntimeError")

    def test_formal(self):
        fixture(self.source)
        self.assertEqual(self.invoke(), 0)
        self.assertEqual(self.order, ["base", "candidate", "candidate", "base", "base", "candidate"])
        def identity(name):
            return json.loads((self.out / (name + ".json")).read_text())["programSHA256"]
        self.assertEqual(identity("base-2"), identity("base-3"))
        self.assertNotEqual(identity("base-1"), identity("candidate-1"))
        extras = dict(clockReads=8, clockStepsMs=[1]*8, eventMs=[1, 2, 2, 3, 4])
        self.assertEqual(mod["sanitized"](dict(extras, programSHA256="untrusted", body="ignored")), extras)
        for path in self.out.iterdir():
            self.assertNotIn("private content", path.read_text())
            self.assertNotIn(self.uuid, path.read_text())
        self.assertEqual(self.invoke(), 1)
        self.assertEqual(len(self.order), 6)

    def test_smoke(self):
        fixture(self.source)
        for path in self.source.glob("*-1.json"):
            data = json.loads(path.read_text())
            for case in data["cases"]:
                case["samples"] = case["samples"][:2]
            for burst in data["bursts"]:
                burst["count"] = 3
            path.write_text(json.dumps(data))
        self.env["RUNNER_NAME"] = mod["RUNNERS"]["vm02"]
        self.assertEqual(self.invoke("vm02", True), 0)
        self.assertEqual(self.order, ["candidate", "base"])
        self.assertEqual(json.loads((self.out / "summary.json").read_text())["status"], "smoke")

    def test_fail_before_build(self):
        self.assertEqual(self.invoke("vm02"), 1)
        self.parents.reverse()
        self.assertEqual(self.invoke(), 1)
        self.parents.reverse()
        self.pr["head"]["repo"]["id"] = 1
        self.assertEqual(self.invoke(), 1)
        self.pr["head"]["repo"]["id"] = 1494600358
        self.env["GITHUB_SHA"] = "e"*40
        self.assertEqual(self.invoke(), 1)
        self.assertFalse(self.out.exists())

    def test_prepare(self):
        calls = []
        (self.root / "fonts").mkdir()
        for name in ("LetterFang.ttf", "Song.ttf"):
            (self.root / "fonts" / name).write_bytes(b"stub")
        for tree in (self.base, self.root):
            (tree / "dist/macos").mkdir(parents=True)
            (tree / "dist/macos/LetterAssistant.html").write_text("synthetic")
        work = self.root / "work"
        work.mkdir()
        with patch.dict(mod, execute=lambda cmd, tree, timeout: calls.append((tree, cmd))):
            mod["prepare"](self.root, self.base, work, mod["plan"]("vm01", True))
        self.assertEqual([x[0] for x in calls], [self.base, self.root, self.root])
        self.assertEqual(calls[-1][1][0], "swiftc")
        first = (work / "appkit.js").read_text().splitlines()[0]
        self.assertEqual(json.loads(first.split("=", 1)[1][:-1]),
                         dict(samples=2, burst=3, warmup=2, pages=[1, 10, 50, 100]))


if __name__ == "__main__":
    unittest.main()
