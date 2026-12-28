"""Synthetic failure cases for the hosted stable release job. No network calls."""
import copy
import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("gate", Path(__file__).resolve().parents[1] / "script/stable_gate.py")
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)
SHA = "d" * 40
SEAL = "a" * 64


class GateTest(unittest.TestCase):
    def test_arm_only_and_immutable_dual_arch_replay(self):
        dual = "265fcb0111917f8424f1b63eac97193e70e28082"
        previous, _ = g.dispatch_matrix(dual, historical_rehearsal=True)
        self.assertIn("intel", previous["platforms"])
        self.assertIn("peer (macos-15-intel)", previous["peer"])
        self.assertIn("peer (letter-mac-arm64-isolated)", previous["peer"])
        self.assertEqual(g.dispatch_matrix(dual)[0], g.JOBS)
        self.assertEqual(set(g.JOBS["platforms"]), {"common", "build-arm", "apple-silicon", "windows-arm"})
        self.assertEqual(set(g.RELEASE_JOBS["platforms"]), {"common", "build-arm", "windows-arm"})
        self.assertEqual(set(g.JOBS["peer"]), {"peer (letter-mac-arm64-isolated)", "peer (ubuntu-24.04)",
                                             "peer (windows-11-arm)", "peer (windows-2025)"})
        self.assertIn("intel-installer", g.origin_bundles("1.6.18")["platforms"])
        self.assertNotIn("intel-installer", g.origin_bundles("1.6.19")["platforms"])
        self.assertIn("apple-installer", g.origin_bundles("1.6.19")["platforms"])

    def test_unique_runs(self):
        self.assertEqual(g.run_list("1/1,2/1,3/1,4/1,5/1,6/1")["soak"], [6, 1])
        for value in ("1/1,2/1,3/1,4/1,5/1,1/2", "1/1", "1/1,2/2,3/1,4/1,5/1,6/0"):
            with self.assertRaises(ValueError):
                g.run_list(value)

    def test_no_duplicate_keys(self):
        with self.assertRaises(ValueError):
            g.load('{"sha":"a","sha":"b"}')

    def test_binary_download_headers(self):
        with patch.object(g.subprocess, "check_output", return_value=b"test") as call:
            g.api("actions/artifacts/12/zip", binary=True)
            self.assertNotIn("Accept: application/octet-stream", call.call_args.args[0])
            g.api("releases/assets/12", binary=True)
            self.assertIn("Accept: application/octet-stream", call.call_args.args[0])

    def test_stale_run(self):
        run = dict(id=45, head_sha=SHA, head_repository={"full_name": g.REPO}, status="completed",
                   conclusion="success", path=".github/workflows/soak.yml", event="workflow_dispatch",
                   run_attempt=1)
        g.check_run(run, "soak", SHA, 45, 1)
        for key, value in (("head_sha", "e" * 40), ("id", 46), ("run_attempt", 2),
                           ("path", ".github/workflows/cloud.yml"), ("event", "pull_request"),
                           ("status", "queued"), ("head_repository", {"full_name": "other/project"}),
                           ("conclusion", "skipped"), ("conclusion", "cancelled"), ("conclusion", "failure")):
            with self.assertRaises(ValueError):
                g.check_run({**run, key: value}, "soak", SHA, 45, 1)

    def test_missing_or_skipped_job(self):
        job = dict(name="offline", status="completed", conclusion="success")
        for jobs in ([], [job, job], [dict(job, conclusion="skipped")], [dict(job, name="unrelated")]):
            with patch.object(g, "api", return_value={"jobs": jobs, "total_count": len(jobs)}):
                with self.assertRaises(ValueError):
                    g.checked_jobs({"id": 83, "run_attempt": 1}, ["offline"])

    def test_current_dispatch_exact_required_jobs(self):
        required, skipped = g.dispatch_matrix(SHA)
        self.assertIn("product-contact", required["regression"])
        self.assertIn("common", required["platforms"])
        self.assertIn("build-resources", required["win-native"])
        self.assertEqual(skipped["platforms"], ["shared-editor-proof"])
        run = {"id": 83, "run_attempt": 1}
        for name in ("regression", "platforms", "win-native"):
            jobs = [dict(name=j, status="completed", conclusion="success") for j in required[name]]
            jobs += [dict(name=j, status="completed", conclusion="skipped") for j in skipped.get(name, ())]
            with patch.object(g, "api", return_value={"jobs": jobs, "total_count": len(jobs)}):
                g.checked_jobs(run, required[name], skipped.get(name, ()))
            new_job = {"regression": "product-contact", "platforms": "common",
                       "win-native": "build-resources"}[name]
            for bad in ([j for j in jobs if j["name"] != new_job],
                        [dict(j, conclusion="failure") if j["name"] == new_job else j for j in jobs],
                        [dict(j, conclusion="skipped") if j["name"] == new_job else j for j in jobs],
                        jobs + [dict(name="unexpected", status="completed", conclusion="success")]):
                with patch.object(g, "api", return_value={"jobs": bad, "total_count": len(bad)}):
                    with self.assertRaises(ValueError):
                        g.checked_jobs(run, required[name], skipped.get(name, ()))

    def test_arm_job_needs_actual_isolated_runner(self):
        vm = "letter-mac-arm64-isolated"
        expected = ["self-hosted", "macOS", "ARM64", vm+"-release"]
        for name in ("apple-silicon", f"peer ({vm})"):
            job = dict(name=name, status="completed", conclusion="success",
                       runner_id=123, runner_name=vm+"-release-example", labels=expected,
                       run_id=83, run_attempt=1, head_sha=SHA,
                       steps=[dict(name="Require local Apple Silicon VM before checkout", number=2,
                                   status="completed", conclusion="success"),
                              dict(name="Run actions/checkout@v4", number=3,
                                   status="completed", conclusion="success")])
            def check(record):
                with patch.object(g, "api", return_value={"jobs": [record], "total_count": 1}):
                    g.checked_jobs({"id": 83, "run_attempt": 1, "head_sha": SHA}, [name], local_mac=name)
            check(job)
            guard, checkout = job["steps"]
            for steps in (None, [], [None], [checkout], [guard], [guard, guard, checkout],
                          [dict(guard, number=4), checkout], [dict(guard, conclusion="skipped"), checkout],
                          [dict(guard, status="in_progress"), checkout], [guard, dict(checkout, conclusion="failure")]):
                with self.assertRaises(ValueError):
                    check(dict(job, steps=steps))
            for bad in (dict(job, head_sha="9"*40), dict(job, run_attempt=2), dict(job, run_id=84),
                        dict(job, runner_id=0), dict(job, runner_name="GitHub Actions 1"),
                        dict(job, runner_name="letter-mac-arm64-compile-2"),
                        dict(job, runner_name=vm+"-example"), dict(job, labels=expected[:-1]+[vm]),
                        dict(job, labels=["macos-26"]), dict(job, labels=["macos-15"]),
                        dict(job, labels=expected[:-1]), dict(job, labels=None)):
                with self.assertRaises(ValueError):
                    check(bad)
        self.assertIn(f"peer ({vm})", g.JOBS["peer"])
        self.assertIn("peer (macos-26)", g.HISTORICAL_JOBS["peer"])
        self.assertNotIn("peer (macos-26)", g.JOBS["peer"])

    def test_release_event_and_optional_matrix(self):
        self.assertIn("common", g.RELEASE_JOBS["platforms"])
        self.assertEqual(set(g.RELEASE_SKIPPED["platforms"]), {"apple-silicon", "shared-editor-proof"})
        jobs = [dict(name=j, status="completed", conclusion="success") for j in g.RELEASE_JOBS["platforms"]]
        jobs += [dict(name=j, status="completed", conclusion="skipped") for j in g.RELEASE_SKIPPED["platforms"]]
        run = {"id": 83, "run_attempt": 1}
        with patch.object(g, "api", return_value={"jobs": jobs, "total_count": len(jobs)}):
            g.checked_jobs(run, g.RELEASE_JOBS["platforms"], g.RELEASE_SKIPPED["platforms"])
        for bad in ([dict(j, conclusion="failure") if j["name"] == "common" else j for j in jobs],
                    [dict(j, conclusion="success") if j["name"] == "apple-silicon" else j for j in jobs],
                    [j for j in jobs if j["name"] != "shared-editor-proof"]):
            with patch.object(g, "api", return_value={"jobs": bad, "total_count": len(bad)}):
                with self.assertRaises(ValueError):
                    g.checked_jobs(run, g.RELEASE_JOBS["platforms"], g.RELEASE_SKIPPED["platforms"])

    def test_historical_matrix_only_for_read_only_pinned_replay(self):
        self.assertEqual(g.dispatch_matrix(g.HISTORICAL_SHA, historical_rehearsal=True),
                         (g.HISTORICAL_JOBS, {}))
        self.assertEqual(g.dispatch_matrix(g.HISTORICAL_SHA), (g.JOBS, g.DISPATCH_SKIPPED))
        self.assertEqual(g.dispatch_matrix(SHA, historical_rehearsal=True), (g.JOBS, g.DISPATCH_SKIPPED))

    def test_channel_and_binding(self):
        plan = dict(id=99, version="1.6.13", inventory={"sha": SHA}, seal=SEAL)
        draft = dict(id=99, name="candidate", tag_name="v1.6.13", target_commitish=SHA,
                     prerelease=False, draft=True, body="notes",
                     assets=[dict(name=g.SUMS, size=50, digest="sha256:" + SEAL, id=12, state="uploaded")])
        g.release_identity(draft, plan, False)
        g.release_identity(dict(draft, draft=False), plan, True)
        reduced = dict(draft)
        reduced["text"] = g.canonical([reduced.pop("name"), reduced.pop("body")])
        g.release_identity(reduced, plan, False)
        for key, wrong in (("draft", False), ("prerelease", True), ("id", 100), ("body", "changed"),
                           ("tag_name", "v1.6.12-linux.2"), ("target_commitish", "main"),
                           ("assets", [dict(draft["assets"][0], id=13)])):
            with self.assertRaises(ValueError):
                g.release_identity({**draft, key: wrong}, plan, False)
        with self.assertRaises(ValueError):
            g.release_identity(draft, dict(plan, seal="1" * 64), False)

    def test_extra_or_missing(self):
        files = {k: {"size": 1, "sha256": SEAL} for k in g.ASSETS["names"]("1.6.13") if k != g.UPDATE}
        g.validate_files(files, "1.6.13")
        with self.assertRaises(ValueError):
            g.validate_files(dict(files, unexpected={}), "1.6.13")
        original = copy.deepcopy(files)
        del files["LICENSE.txt"]
        with self.assertRaises(ValueError):
            g.validate_files(files, "1.6.13")
        with self.assertRaises(ValueError):
            g.compare(b"wrong", original["LICENSE.txt"], "LICENSE.txt")

    def test_local_refusal(self):
        with self.assertRaises(ValueError):
            g.execute(dict(PHASE="ready", GITHUB_REPOSITORY=g.REPO, GITHUB_EVENT_NAME="workflow_dispatch",
                           RUNNER_ENVIRONMENT="self-hosted"))


if __name__ == "__main__":
    unittest.main()

