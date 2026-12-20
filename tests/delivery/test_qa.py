"""Small synthetic queue, environment binding, reporting and dispatch guard checks."""

import copy
import hashlib
import io
import json
import tempfile
import unittest
import xml.etree.ElementTree as ET
from contextlib import closing
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from script.delivery import catalog, probe, qa, results

SHA = "a" * 40
BRANCH = "codex/synthetic"
BASE = "b" * 40


def sample():
    request = catalog.task("pane", SHA, BRANCH, BASE)
    jobs = [
        {
            "name": name,
            "status": "completed",
            "conclusion": "success",
            "startedAt": "2026-01-10T00:00:01Z",
            "completedAt": "2026-01-10T00:00:04Z",
        }
        for name in [*request["jobs"], "test-index"]
    ]
    proof = {
        "databaseId": 41,
        "url": catalog.BASE_URL + "41",
        "headSha": SHA,
        "event": "workflow_dispatch",
        "status": "completed",
        "conclusion": "success",
        "headBranch": BRANCH,
        "path": ".github/workflows/regression.yml",
        "attempt": 1,
        "jobs": jobs,
    }
    observations = [
        dict(
            name=n,
            run=41,
            sha=SHA,
            attempt=1,
            environment=dict(
                runner="github-hosted",
                image_version="20261201",
                os="Linux",
                arch="X64",
                tools={"python": "3.11"},
            ),
            cases=[],
        )
        for n in request["jobs"]
    ]
    observations[1]["cases"] = [
        dict(name=n, state="success", seconds=0.02)
        for n in ("tests/live-preview.cjs", "tests/draft-handoff.cjs")
    ]
    return request, proof, observations


class Index(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.db = qa.database(self.root)
        self.addCleanup(self.db.close)

    def test_required_pane_checks_run_on_a_new_candidate_branch(self):
        workflow = (catalog.ROOT / ".github/workflows/regression.yml").read_text(encoding="utf-8")
        pane = workflow.split("\n  word-pane:\n", 1)[1].split("\n  draft-receipts:\n", 1)[0]
        request = catalog.task("layout", SHA, "codex/xc1-candidate", BASE)
        self.assertIn("word-pane", request["jobs"])
        for path in results.required_cases(request, "word-pane"):
            command = f"script.delivery.probe case node {path}"
            steps = [step for step in pane.split("\n      - ") if command in step]
            self.assertEqual(len(steps), 1, path)
            self.assertNotIn("\n        if:", steps[0], path)

    def test_installed_editor_requires_each_host_and_original_failure_status(self):
        mac = catalog.task("desktop", SHA, BRANCH, BASE)
        win = catalog.task("windows", SHA, BRANCH, BASE)
        for req, host in [(mac, "apple-silicon"), (mac, "intel"), (win, "test")]:
            cases = results.required_cases(req, host)
            self.assertIn("tests/live-preview-ui.cjs", cases)
            if host != "test":
                self.assertIn("tests/mac-installed.sh", cases)
                self.assertIn("tests/native.sh", cases)
                self.assertEqual("tests/desktop.sh" in cases, host == "apple-silicon")
        for args in [
            ["bash", "-c", "true"],
            ["bash", "tests/other.sh"],
            ["bash", "tests/desktop.sh", "extra"],
        ]:
            with self.assertRaises(ValueError):
                probe.run_case(args)
        env = {"GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_REF": "refs/heads/codex/synthetic"}
        with (
            patch.dict(probe.ENV, env),
            patch.object(probe, "temp", return_value=self.root),
            patch.object(
                probe.subprocess, "run", return_value=probe.subprocess.CompletedProcess([], 8)
            ) as synthetic,
        ):
            self.assertEqual(probe.run_case(["bash", "tests/desktop.sh"]), 8)
            synthetic.assert_called_once_with(["bash", "tests/desktop.sh"], check=False)
        receipt = json.loads((self.root / "la-commands.jsonl").read_text())
        self.assertEqual(receipt["state"], "failure")
        self.assertEqual(set(receipt), {"name", "state", "seconds"})

    def test_impact_and_compaction(self):
        self.assertEqual(catalog.route(["docs/notes.md"])["selected"], [])
        self.assertIn("peer", catalog.route(["collab/media.go"])["selected"])
        self.assertEqual(catalog.route(["src/font-identity.js", "src/editor.js"])["selected"], ["layout"])
        self.assertEqual(catalog.route(["tests/linux-parity.py"])["selected"], ["linux"])
        self.assertTrue(
            {"peer", "linux", "desktop", "layout", "windows"}
            <= set(catalog.route(["src/register.js"], "merge")["selected"])
        )
        self.assertIn("cloud.yml", catalog.route(["LICENSE"], "release")["release_checks"])
        self.assertEqual(catalog.compact({"layout", "pane", "editor", "lab"}), ["layout"])
        self.assertIn("linux-parity", catalog.jobs("linux", BRANCH))
        self.assertEqual(
            probe.job_name(
                "linux-desktop", "", {"cpu": "aarch64", "image": "ubuntu-22.04-arm", "arch": "arm64"}
            ),
            catalog.jobs("linux", BRANCH)[1],
        )
        with self.assertRaises(ValueError):
            catalog.task("linux", SHA, "main", BASE)
        with self.assertRaises(ValueError):
            catalog.lane_for("platforms.yml", {"linux_only": "true", "tag": "v0.1.0"})
        for lane, (name, values, _, _) in catalog.SUITES.items():
            self.assertEqual(catalog.lane_for(name + ".yml", values), lane)
            self.assertNotEqual(name, "cloud")

    def test_linux_community_receipts(self):
        params = {"linux_only": True, "apple_locally": False, "linux_rootfs": True}
        self.assertEqual(catalog.lane_for("platforms.yml", params), "linux-rootfs")
        self.assertEqual(catalog.lane_for("platforms.yml", dict(params, linux_rootfs=False)), "linux")
        with self.assertRaises(ValueError):
            catalog.lane_for("platforms.yml", dict(params, linux_only=False))
        with self.assertRaises(ValueError):
            catalog.lane_for("platforms.yml", dict(params, tag="v1.6.12"))
        self.assertEqual(catalog.route(["tests/linux/rootfs/run.sh"])["selected"], ["linux-rootfs"])
        req = catalog.task("linux-rootfs", SHA, BRANCH, BASE)
        names = req["jobs"]
        self.assertEqual(len(names), 9)
        self.assertEqual(names[:3], catalog.jobs("linux", BRANCH))
        self.assertEqual(names[-1], probe.job_name("layout", "", {}))
        for distro in ("beige", "nile", "yangtze"):
            for arch in ("amd64", "arm64"):
                name = probe.job_name("rootfs", "", {"suite": distro, "arch": arch})
                self.assertEqual(name in names, (distro, arch) != ("yangtze", "arm64"))
        _, proof, obs = sample()
        proof["jobs"] = [dict(proof["jobs"][0], name=n) for n in names]
        receipts = [dict(obs[0], name=n) for n in names]
        self.assertTrue(results.analyze(req, proof, receipts, pending=True)["checks_complete"])
        self.assertFalse(results.analyze(req, proof, receipts[:-1], pending=True)["checks_complete"])
        for state in ("skipped", "failure", "cancelled"):
            proof["jobs"][3]["conclusion"] = state
            self.assertFalse(results.analyze(req, proof, receipts, pending=True)["checks_complete"])

    def test_queue_sharing_and_environment_match(self):
        req, p, obs = sample()
        r = qa.reserve(self.db, self.root, req)
        qa.attach(self.db, r["id"], 41, True)
        with closing(qa.database(self.root)) as second:
            self.assertEqual(
                qa.reserve(second, self.root, {**req, "ref": "codex/alias"})["decision"], "join"
            )
            with (
                patch.object(qa, "load_proof", return_value=p),
                patch.object(qa, "receipt", return_value=(obs, "sha256:" + "d" * 64)),
            ):
                out = qa.collect(second, self.root, 41)
                self.assertTrue(out["verified"])
            self.assertEqual(qa.collect(second, self.root, 41)["runner_seconds"], 9)
        self.assertEqual(qa.reserve(self.db, self.root, req, "0" * 64)["decision"], "available")
        self.assertEqual(qa.reserve(self.db, self.root, req, out["environment_key"])["decision"], "reuse")
        self.assertEqual(qa.stats(self.db)["confirmed_reuses"], 1)
        for key, change in (
            ("sha", "f" * 40),
            ("baseline", "c" * 40),
            ("parameters", {}),
            ("dependencies", {}),
        ):
            self.assertNotEqual(qa.scope(req), qa.scope({**req, key: change}))
        (self.root / out["report"] / "results.json").write_text("{}")
        with self.assertRaises(ValueError):
            qa.reserve(self.db, self.root, req, out["environment_key"])

    def test_uncertain_submission_cannot_be_resent(self):
        req, proof, _ = sample()
        with patch.object(qa, "canonical"), patch.object(qa, "gh", return_value=b"old gh") as send:
            self.assertEqual(qa.launch(self.db, self.root, req, [])["decision"], "check-remote")
            self.assertEqual(qa.launch(self.db, self.root, req, [], retry="unknown")["decision"], "join")
            send.assert_called_once()
        with self.assertRaises(ValueError):
            qa.verify_run(req, {**proof, "event": "release"}, 41)
        with self.assertRaises(ValueError):
            qa.verify_run(req, {**proof, "path": ".github/workflows/cloud.yml"}, 41)

    def test_results_fail_closed(self):
        req, p, obs = sample()
        self.assertFalse(results.analyze(req, p, obs, pending=True)["verified"])
        normal = results.analyze(req, p, obs)
        self.assertTrue(normal["verified"])
        self.assertEqual(normal["case_summary"]["counts"], {"success": 2})
        self.assertFalse(qa.finalize(req, p, obs, None)["verified"])
        for outcome in ["failure", "timed_out", "skipped", "cancelled", "neutral", None]:
            bad = copy.deepcopy(p)
            bad["jobs"][0]["conclusion"] = outcome
            self.assertFalse(results.analyze(req, bad, obs)["verified"])
        with self.assertRaises(ValueError):
            results.analyze(req, p, [*obs, obs[0]])
        with self.assertRaises(ValueError):
            results.analyze(req, {**p, "attempt": 2}, obs)
        with self.assertRaises(ValueError):
            results.analyze(req, {**p, "headSha": BASE}, obs)
        self.assertFalse(results.analyze(req, {**p, "jobs": p["jobs"][:1]}, obs[:1])["verified"])
        self.assertFalse(results.analyze(req, p, [])["verified"])
        obs[0]["environment"]["image_version"] = "20261202"
        self.assertNotEqual(results.analyze(req, p, obs)["condition_key"], normal["condition_key"])
        obs[1]["cases"].pop()
        self.assertFalse(results.analyze(req, p, obs)["verified"])
        obs[0]["environment"]["runner"] = "self-hosted"
        self.assertFalse(results.analyze(req, p, obs)["verified"])

    def test_incomplete_index_roundtrip(self):
        req, p, obs = sample()
        p["jobs"][-1]["conclusion"] = "failure"
        p["jobs"][-1]["steps"] = [dict(name="Incomplete checks", conclusion="failure")]
        p["conclusion"] = "failure"
        obs[1]["cases"].pop()
        for subset in (obs, obs[:1]):
            out = self.root / "partial"
            results.save(out, results.analyze(req, p, subset, pending=True))
            buffer = io.BytesIO()
            with ZipFile(buffer, "w") as archive:
                for file in out.iterdir():
                    archive.write(file, file.name)
            data = buffer.getvalue()
            digest = "sha256:" + hashlib.sha256(data).hexdigest()
            replay = qa.read_archive(data, digest, req, p)
            result = qa.finalize(req, p, replay, digest)
            self.assertFalse(result["verified"])
            failures = [i for i in result["problems"] if i["name"] == "test-index"]
            self.assertEqual(len(failures), 1)
            self.assertEqual(failures[0]["steps"], ["Incomplete checks"])
            self.assertEqual(result["case_summary"]["counts"]["missing"], 3 - len(subset))

    def test_read_exact_digest_and_escape_failure_details(self):
        req, p, obs = sample()
        p["jobs"][0]["steps"] = [dict(name='bad <script> & "tag"', conclusion="failure")]
        result = results.analyze(req, p, obs, pending=True)
        self.assertFalse(result["checks_complete"])
        out = self.root / "raw"
        results.save(out, result)
        self.assertNotIn("<script>", (out / "index.html").read_text())
        self.assertEqual(len(ET.parse(out / "junit.xml").findall(".//failure")), 1)
        data = io.BytesIO()
        with ZipFile(data, "w") as z:
            for file in out.iterdir():
                z.write(file, file.name)
        payload = data.getvalue()
        sig = "sha256:" + hashlib.sha256(payload).hexdigest()
        self.assertEqual(len(qa.read_archive(payload, sig, req, p)), 2)
        with self.assertRaises(ValueError):
            qa.read_archive(payload + b"!", sig, req, p)
        with self.assertRaises(ValueError):
            qa.read_archive(payload, sig, {**req, "baseline": "f" * 40}, p)
        with self.assertRaises(ValueError):
            qa.read_archive(payload, sig, req, {**p, "attempt": 2})
        self.assertEqual(json.loads((out / "results.json").read_bytes())["summary"]["counts"]["failure"], 1)
