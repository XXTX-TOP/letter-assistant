"""Only synthetic series and event envelopes. No probe launch."""
from copy import deepcopy
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch

mod = runpy.run_path(str(Path(__file__).with_name("stages.py")))
check = mod["validate"]
rejected = mod["common"]["Rejected"]


def fixture():
    series = []
    for n, pos in ((50, "end"), (100, "end"), (100, "middle")):
        for i, order in enumerate((("product", "timer", "message", "microtask"),
                                   ("timer", "message", "microtask", "product"),
                                   ("message", "microtask", "product", "timer"),
                                   ("microtask", "product", "timer", "message"))):
            for policy in order:
                values = [dict(prompt=True, forced=policy == "microtask", event=1, queue=1, paint=1,
                               throughPaint=3, frame=16, next=32, inputToDOM=3, inputToFrame=16)
                          for _ in range(20)]
                series.append(dict(pages=n, position=pos, round=i+1, policy=policy, values=values,
                                   editPage=n if pos == "end" else 49, pagesAfter=n,
                                   fullMatch=True, draftMatch=True, previewMatch=True, caretMatch=True))
    controls = [dict(mode=kind, count=n, pagesAfter=100, editPage=100, fullMatch=True,
                     draftMatch=True, previewMatch=True, caretMatch=True)
                for kind, n in (("burst", 20), ("composition", 1))]
    return dict(schema=2, controls=controls, hosted=True, runnerEnvironment="self-hosted", observations=series,
                clockStepsMs=[1, 1, 1], untrusted="never export this")


class StageChecks(unittest.TestCase):
    def test_only_measured_fields(self):
        safe = check(fixture())
        self.assertEqual(set(safe), {"observations", "clockStepsMs", "controls"})
        self.assertEqual(sum(len(x["values"]) for x in safe["observations"]), 960)

    def test_unwrapped_product_checks(self):
        for key, value in (("count", 1), ("mode", "composition"), ("editPage", 99), ("pagesAfter", 99),
                           ("draftMatch", False), ("caretMatch", 1), ("previewMatch", False), ("leak", 1)):
            broken = fixture()
            broken["controls"][0][key] = value
            with self.subTest(key=key), self.assertRaises(rejected):
                check(broken)
        for i in (0, 1):
            broken = fixture()
            broken["observations"][i]["values"][0]["forced"] = True
            with self.assertRaises(rejected):
                check(broken)
        with self.assertRaises(rejected):
            check({**fixture(), "controls": []})

    def test_broken_proofs(self):
        original = fixture()
        for key, value in (("draftMatch", False), ("previewMatch", 1), ("caretMatch", False),
                           ("fullMatch", False), ("pagesAfter", 49), ("editPage", 0),
                           ("round", True), ("position", "middle"), ("secret", "no"),
                           ("values", []), ("policy", "microtask")):
            with self.subTest(key=key), self.assertRaises(rejected):
                broken = deepcopy(original)
                broken["observations"][0][key] = value
                check(broken)
        for key, value in (("event", -1), ("throughPaint", 2), ("next", 15), ("frame", 1),
                           ("paint", True), ("queue", float("nan")), ("forced", True),
                           ("inputToDOM", 17), ("prefix", "never export"), ("prompt", 1)):
            with self.subTest(key=key), self.assertRaises(rejected):
                broken = deepcopy(original)
                broken["observations"][0]["values"][0][key] = value
                check(broken)
        for key, value in (("failure", True), ("hosted", False), ("clockStepsMs", ["no"]),
                           ("observations", original["observations"][1:])):
            with self.subTest(key=key), self.assertRaises(rejected):
                check({**original, key: value})

    def test_order_and_stale_claim(self):
        broken = fixture()
        broken["observations"][3]["values"][0]["prompt"] = False
        with self.assertRaises(rejected):
            check(broken)
        broken = fixture()
        broken["observations"].reverse()
        with self.assertRaises(rejected):
            check(broken)

    def test_event_binding(self):
        root = Path.cwd().resolve()
        actor = {"id": 69441812}
        repo = {"id": 1494600358, "full_name": "XXTX-TOP/letter-assistant"}
        branch = "codex/mac-input-stages-test"
        base = "codex/mac-perf-test"
        pr = dict(number=1, user=actor, head=dict(sha="b"*40, repo=repo, ref=branch),
                  base=dict(sha="a"*40, repo=repo, ref=base))
        with tempfile.TemporaryDirectory() as d:
            payload = Path(d) / "event.json"
            payload.write_text(json.dumps(dict(number=1, action="synchronize", sender=actor, pull_request=pr)))
            env = dict(GITHUB_ACTIONS="true", GITHUB_EVENT_NAME="pull_request", GITHUB_RUN_ATTEMPT="1",
                       GITHUB_REPOSITORY=repo["full_name"], GITHUB_REPOSITORY_ID="1494600358",
                       GITHUB_ACTOR="XXTX-TOP", GITHUB_ACTOR_ID="69441812", GITHUB_TRIGGERING_ACTOR="XXTX-TOP",
                       GITHUB_JOB="stages", RUNNER_ENVIRONMENT="self-hosted", LETTER_MAC_ISOLATED="1",
                       RUNNER_ARCH="ARM64", RUNNER_OS="macOS", RUNNER_NAME="letter-mac-arm64-isolated-pr-1",
                       GITHUB_EVENT_PATH=str(payload), GITHUB_REF="refs/pull/1/merge",
                       GITHUB_BASE_REF=base, GITHUB_HEAD_REF=branch, GITHUB_SHA="c"*40)
            def fake(*args):
                if args[0] == "/usr/sbin/sysctl":
                    return "VirtualMac-test"
                return {"--show-toplevel": str(root), "HEAD": env["GITHUB_SHA"], "-uno": "",
                        env["GITHUB_SHA"]: "parent " + "a"*40 + "\nparent " + "b"*40}[args[-1]]
            source = mod["source"]
            with patch.dict(os.environ, env, clear=True), patch("sys.platform", "darwin"), \
                    patch("platform.machine", return_value="arm64"), patch.dict(source.__globals__, capture=fake):
                self.assertEqual(source(root)["head"], "b"*40)
                for key, value in (("RUNNER_NAME", "letter-mac-arm64-isolated-release"),
                                   ("RUNNER_NAME", "letter-mac-arm64-isolated-perf-2"),
                                   ("GITHUB_RUN_ATTEMPT", "2"), ("GITHUB_REF", "refs/pull/2/merge"),
                                   ("GITHUB_JOB", "other"), ("GITHUB_EVENT_NAME", "pull_request_target"),
                                   ("GITHUB_ACTOR_ID", "1"), ("GITHUB_BASE_REF", "main"),
                                   ("GITHUB_HEAD_REF", branch+"-new")):
                    with self.subTest(key=key), patch.dict(os.environ, {key:value}), self.assertRaises(rejected):
                        source(root)
                for side in ("head", "base"):
                    bad = deepcopy(pr)
                    bad[side]["sha"] = "d"*40
                    payload.write_text(json.dumps(dict(number=1, action="opened", sender=actor, pull_request=bad)))
                    with self.assertRaises(rejected):
                        source(root)


if __name__ == "__main__":
    unittest.main()
