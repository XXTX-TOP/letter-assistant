"""Exercise the signing client and release state transitions with synthetic inputs only."""
import base64
import copy
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "script"))
import release_order as client
import stable_build as build
import stable_gate as gate

V = "1.7.0"
SHA = "a" * 40
BRANCH = client.version_sha(V, SHA)
OTHER = "c" * 40


def simulated(folder):
    for name in gate.ASSETS["names"](V):
        if name != gate.UPDATE:
            (folder / name).write_bytes(b"x" * 1000001 if name.endswith(".pkg") else name.encode())
    return dict(phase="assemble", run=200, attempt=1, version=V, branch=BRANCH, verifier=SHA,
                inventory={"sha": SHA, "artifacts": build.inventory(folder, V)})


class Capacity(unittest.TestCase):
    """One-shot, fail-closed recovery for the unassigned ARM64 job only."""
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.file = Path(directory.name) / "order.json"
        runs = {k: i for i, k in enumerate(["preflight", *client.JOBS], 11)}
        self.state = dict(version=V, sha=SHA, status="HOLD", pinned=True, runs=runs,
                          reason="platforms did not pass; run 13", finished=["preflight", "regression"])
        self.controller = client.Controller(self.file, self.state)
        self.dispatch = []
        self.data = {"git/ref/heads/" + BRANCH: {"object": {"sha": SHA}}}
        for key, n in {**runs, "review": 66}.items():
            kind = "cloud" if key in ("preflight", "review") else key
            self.data[f"actions/runs/{n}"] = dict(
                id=n, head_branch=BRANCH, head_sha=OTHER if key == "review" else SHA, event="workflow_dispatch",
                path=f".github/workflows/{kind}.yml", status="completed", run_attempt=1,
                conclusion="failure" if key == "platforms" else "success")
        self.arm = dict(id=400, name="apple-silicon", runner_id=0, runner_name="", labels=["macos-26"],
                        status="completed", conclusion="cancelled", steps=[])
        self.jobs = [self.arm] + [dict(name=k, status="completed", conclusion="success")
                                  for k in ("intel", "build-arm", "windows-arm")]
        self.data["actions/runs/13/attempts/1/jobs?per_page=100"] = dict(total_count=4, jobs=self.jobs)
        self.annotations = [
            dict(message="The job was not acquired by Runner of type hosted even after multiple attempts"),
            dict(message="Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.")]
        self.data["check-runs/400/annotations?per_page=100"] = self.annotations
        api = patch.object(client, "api", self.api)
        api.start()
        self.addCleanup(api.stop)
        self.receipt = dict(run=66, verifier=OTHER, incident=client.capacity_evidence(V, SHA, 13))
        get = patch.object(client, "receipt", return_value=self.receipt)
        get.start()
        self.addCleanup(get.stop)

    def api(self, path, *, method="GET", body=None):
        if method == "POST":
            self.assertEqual(path, "actions/workflows/platforms.yml/dispatches")
            self.assertEqual(body, {"ref": BRANCH, "inputs": {"apple_locally": "false"}})
            self.dispatch.append(body)
            return {"workflow_run_id": 77}
        self.assertEqual(method, "GET")
        return self.data[path]

    def test_retain_five_and_preflight(self):
        retained = self.state["runs"].copy()
        self.controller.retry_capacity(66, OTHER)
        self.assertEqual(self.dispatch, [])
        self.assertNotIn("platforms", self.state["runs"])
        self.assertEqual(self.state["capacity_history"], [self.receipt])
        self.assertEqual(self.file.read_bytes(), client.canonical(self.state))
        for _ in range(2):
            self.controller.start("preflight", {"version": V})
            for key, inputs in client.JOBS.items():
                self.controller.start(key, inputs)
        self.assertEqual(len(self.dispatch), 1)
        self.assertEqual(self.state["runs"], dict(retained, platforms=77))
        self.assertEqual(self.state["finished"], ["preflight", "regression"])
        with self.assertRaises(ValueError):
            self.controller.retry_capacity(66, OTHER)
        self.data["actions/runs/77"] = dict(self.data["actions/runs/13"], id=77)
        with self.assertRaisesRegex(ValueError, "did not pass"):
            self.controller.wait(["platforms"], 120)

    def test_ga17_specific_platform_contract(self):
        version = "1.6.17"
        sha = "4955821bd8b4c09481827dd3f3c403eedf4aa5c2"
        branch = client.version_sha(version, sha)
        run = self.data["actions/runs/13"]
        run.update(head_sha=sha, head_branch=branch)
        page = self.data["actions/runs/13/attempts/1/jobs?per_page=100"]
        common = dict(name="common", status="completed", conclusion="success")
        proof = dict(name="shared-editor-proof", status="completed", conclusion="skipped", steps=[])
        for j in [*self.jobs, common, proof]:
            j.update(run_id=13, run_attempt=1, head_sha=sha)
        with self.assertRaises(ValueError):
            client.capacity_evidence(version, sha, 13)
        self.jobs.extend([common, proof])
        page["total_count"] = 6
        self.assertEqual(client.capacity_evidence(version, sha, 13)["job"], self.arm["id"])
        for target, field, value in [
            (common, "conclusion", "failure"), (common, "conclusion", "skipped"),
            (proof, "conclusion", "success"), (proof, "conclusion", "failure"), (proof, "steps", [{}]),
            (proof, "name", "common"), (page, "total_count", 7), (common, "head_sha", OTHER),
            (self.arm, "run_attempt", 2), (self.arm, "run_id", 3), (self.arm, "runner_id", 1),
            (self.arm, "steps", [{}]), (self.annotations[1], "message", "unknown"),
        ]:
            with self.subTest(field=field, value=value), patch.dict(target, {field: value}):
                with self.assertRaises(ValueError):
                    client.capacity_evidence(version, sha, 13)

    def test_refuse_ambiguous_or_started_runs(self):
        for target, key, bad in [
            (self.state, "status", "ACTIVE"), (self.state, "dispatching", "platforms"),
            (self.state, "publishing", True), (self.state, "draft", 8),
            (self.state, "reason", "other incident"), (self.state, "finished", ["preflight", "platforms"]),
            (self.state, "capacity_history", [self.receipt]),
            (self.arm, "runner_id", 1), (self.arm, "runner_name", "assigned"), (self.arm, "steps", [{}]),
            (self.arm, "labels", ["self-hosted"]), (self.arm, "conclusion", "failure"),
            (self.jobs[1], "conclusion", "failure"), (self.jobs[2], "conclusion", "skipped"),
            (self.annotations[0], "message", "cancelled manually"), (self.annotations[1], "message", ""),
            (self.data["git/ref/heads/" + BRANCH]["object"], "sha", OTHER),
            (self.data["actions/runs/13"], "path", ".github/workflows/peer.yml"),
            (self.data["actions/runs/13"], "run_attempt", 2),
            (self.data["actions/runs/13"], "head_sha", OTHER),
            (self.data["actions/runs/13"], "head_branch", "main"),
            (self.data["actions/runs/17"], "conclusion", "cancelled"),
            (self.data["actions/runs/16"], "run_attempt", 2),
            (self.data["actions/runs/66"], "head_sha", SHA),
            (self.data["actions/runs/66"], "conclusion", "failure"),
            (self.receipt["incident"], "failed", 90), (self.receipt["incident"], "client", "0" * 64),
        ]:
            with self.subTest(field=key, value=bad), patch.dict(target, {key: bad}):
                with self.assertRaises(ValueError):
                    self.controller.retry_capacity(66, OTHER)
                self.assertFalse(self.file.exists())
                self.assertEqual(self.dispatch, [])


class Signing(unittest.TestCase):
    def test_binding(self):
        from cryptography.exceptions import InvalidSignature
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        from cryptography.hazmat.primitives import serialization
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp).resolve()
            files = folder / "files"
            files.mkdir()
            p = simulated(files)
            private = Ed25519PrivateKey.generate()
            key = folder / "ephemeral-test"
            key.write_bytes(private.private_bytes(serialization.Encoding.Raw,
                                                  serialization.PrivateFormat.Raw, serialization.NoEncryption()))
            key.chmod(0o600)
            pub = private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
            with patch.object(client, "SIGNING_KEY", key):
                env = client.sign(p, V, SHA, 200)
                for bad in (dict(p, phase="stage"), dict(p, verifier=OTHER), dict(p, version="1.6.13"),
                            dict(p, attempt=2), dict(p, branch="main")):
                    with self.assertRaises(ValueError):
                        client.sign(bad, V, SHA, 200)
                key.chmod(0o644)
                with self.assertRaises(ValueError):
                    client.sign(p, V, SHA, 200)
            with self.assertRaises(InvalidSignature):
                build.signed_files(dict(p, notes="tampered"), env, files, pub)
            bad = copy.deepcopy(env)
            bad["update"]["signature"] = base64.b64encode(bytes(64)).decode()
            with self.assertRaises(InvalidSignature):
                build.signed_files(p, bad, files, pub)
            manifest = build.signed_files(p, env, files, pub)
            with patch.object(build, "OUT", files):
                sealed = dict(p, seal=manifest)
                self.assertEqual(len(build.release_files(sealed)), 17)
                (files / "unexpected.docx").write_text("synthetic")
                with self.assertRaises(ValueError):
                    build.release_files(sealed)

    def test_versions(self):
        for v in ("v1.6.13", "1.6.13-linux.1", "1.6.01", "1.2", ".1.2.3", "1.2.3\n"):
            with self.assertRaises(ValueError):
                client.version_sha(v, SHA)
        with self.assertRaises(ValueError):
            client.version_sha(V, "main")

    def test_no_implicit_submission_in_ci(self):
        with patch.dict(os.environ, {"CI": "true"}):
            with self.assertRaises(ValueError):
                client.main()


class Draft(unittest.TestCase):
    """Use real inventory and checksum rules, with no GitHub writes or key access."""
    def test_stage_resumes_without_replacing_assets(self):
        with tempfile.TemporaryDirectory() as root:
            files = Path(root) / "stable-files"
            files.mkdir()
            plan = simulated(files)
            (files / gate.UPDATE).write_bytes(b"only-for-simulated-upload")
            table = gate.ASSETS["checksums"](files, V)
            (files / gate.SUMS).write_bytes(table)
            report = files.parent / "stable-evidence.json"
            body = "Synthetic\n"
            plan.update(phase="stage", seal=gate.fingerprint(table), notes=gate.fingerprint(body.encode()))
            report.write_bytes(client.canonical(plan))
            env = {"GH_TOKEN": "synthetic", "GITHUB_SHA": SHA, "GITHUB_RUN_ID": "200",
                   "GITHUB_REF_NAME": BRANCH}
            drafts = []

            def get(route):
                if route == "releases?per_page=100":
                    return drafts
                self.assertEqual(route, "releases/84")
                return drafts[0]

            def create(args, **kw):
                self.assertIn("POST", args)
                data = gate.load(kw["input"])
                self.assertTrue(data["draft"])
                self.assertEqual(data["target_commitish"], SHA)
                drafts.append(dict(data, assets=[], id=84))
                return client.canonical(drafts[0])

            def add(args, **kw):
                name = args[-1].split("?name=")[1]
                self.assertEqual(args[-1], f"https://uploads.github.com/repos/{gate.REPO}/releases/84/assets?name={name}")
                content = (files / name).read_bytes()
                entries = drafts[0]["assets"]
                entries.append(dict(id=len(entries)+1, size=len(content), digest="sha256:"+gate.fingerprint(content),
                                    name=name, state="uploaded"))
                if len(entries) == 4 and not getattr(self, "interrupted", False):
                    self.interrupted = True
                    raise TimeoutError("lost upload response")

            with patch.object(build, "OUT", files), patch.object(build, "REPORT", report), \
                    patch.object(build, "notes", return_value=body), patch.object(gate, "channels"), \
                    patch.object(gate, "summary"), patch.object(gate, "api", get), \
                    patch.object(build.subprocess, "check_output", create), patch.object(build.subprocess, "run", add):
                with patch.object(build.time, "sleep") as pause:
                    build.upload(env)
                    pause.assert_called_once()
                build.upload(env)
                build.upload(env)
                self.assertEqual(len(drafts), 1)
                self.assertEqual(len(drafts[0]["assets"]), 17)
                drafts[0]["assets"][0]["digest"] = "sha256:" + "b"*64
                with self.assertRaisesRegex(ValueError, "draft collision"):
                    build.upload(env)
                self.assertEqual(len(drafts[0]["assets"]), 17)


class Run(unittest.TestCase):
    def setUp(self):
        self.data = dict(version=V, sha=SHA, status="SUBMITTED", runs={}, finished=[])
        self.calls = []
        self.jobs = {}
        self.fail = None
        self.main = OTHER
        self.lost = set()
        self.age = 0
        self.current = dict(id=99, draft=True, tag_name="v" + V, prerelease=False, target_commitish=SHA,
                            updated_at="sealed", assets=[{"id": i} for i in range(17)])
        self.sandbox = tempfile.TemporaryDirectory()
        self.addCleanup(self.sandbox.cleanup)
        self.controller = client.Controller(Path(self.sandbox.name) / "state", self.data)

    def api(self, path, method="GET", body=None):
        if method != "GET":
            self.calls.append((path, body))
        if path == "releases/latest":
            return {"tag_name": "v1.6.13"}
        if path.startswith("git/matching-refs/heads/"):
            return []
        if path == "git/refs":
            return {"object": {"sha": body["sha"]}}
        if path == "git/ref/heads/" + BRANCH:
            return {"object": {"sha": SHA}}
        if path.startswith("actions/workflows/"):
            wf = path.split("/")[2].split(".")[0]
            self.assertEqual(body["ref"], BRANCH)
            key = body["inputs"].get("phase", wf)
            rid = len(self.jobs) + 101
            self.jobs[rid] = dict(id=rid, run_attempt=1, head_sha=SHA, event="workflow_dispatch",
                                  head_branch=BRANCH, path=".github/workflows/" + wf + ".yml",
                                  status="completed", conclusion="failure" if key == self.fail else "success")
            return {"workflow_run_id": rid}
        if path == "releases/99":
            if method == "PATCH":
                self.assertEqual(body, {"draft": False, "make_latest": "true"})
                self.current["draft"] = False
                self.maybe_lost(path)
            return self.current
        if path == "git/ref/heads/main":
            return {"object": {"sha": self.main}}
        if path == "git/refs/heads/main":
            self.assertEqual(body, {"sha": SHA, "force": False})
            self.main = SHA
            self.maybe_lost(path)
            return {}
        if path.startswith("actions/runs?event=release"):
            for number, wf in enumerate(client.AFTER, 301):
                self.jobs[number] = dict(id=number, run_attempt=1, head_sha=SHA, event="release",
                                         head_branch="v"+V, path=".github/workflows/"+wf+".yml",
                                         status="completed", conclusion="success")
            return {"workflow_runs": [self.jobs[k] for k in range(301, 304)]}
        if path.startswith("actions/runs/"):
            return self.jobs[int(path.split("/")[-1])]
        self.fail_bad_route(path)

    def maybe_lost(self, path):
        if path in self.lost:
            self.lost.remove(path)
            raise client.TransportError("response lost after write")

    def fail_bad_route(self, path):
        raise AssertionError(path)

    def record(self, rid, phase):
        before = {"assemble": "preflight", "stage": "assemble", "intake": "stage", "ready": "intake", "public": "ready"}
        return dict(phase=phase, run=rid, id=99, version=V, verifier=SHA, inventory={"sha": SHA},
                    previous=self.data["runs"].get(before.get(phase)), draft_updated_at="sealed",
                    base={"tag": "v1.6.13", "main": OTHER}, approved_ids=list(range(17)),
                    checked_at=client.time.time() - self.age)

    def execute(self):
        with patch.object(client.time, "sleep"), patch.object(client, "api", self.api), \
                patch.object(client, "receipt", self.record), \
                patch.object(client, "sign", return_value={"synthetic": True}):
            self.controller.run()

    def test_full_order_once(self):
        self.execute()
        count = len(self.calls)
        self.execute()
        self.assertEqual(len(self.calls), count)
        self.assertEqual(self.data["status"], "DONE")
        self.assertEqual([p for p, _ in self.calls].count("releases/99"), 1)
        self.assertEqual(len(self.data["finished"]), 15)
        self.assertFalse(self.current["draft"])

    def test_preflight_blocks_expensive_dispatches(self):
        self.fail = "preflight"
        with self.assertRaisesRegex(ValueError, "preflight"):
            self.execute()
        self.assertEqual(list(self.data["runs"]), ["preflight"])

    def test_ambiguous_dispatch_reuses_only_matching_run(self):
        self.data.update(dispatching="preflight", sent_at="2026-01-01T00:00:00Z")
        item = dict(id=411, head_branch=BRANCH, created_at=self.data["sent_at"],
                    display_title="stable preflight " + BRANCH)
        with patch.object(client, "api", side_effect=[
                {"object": {"sha": SHA}}, {"workflow_runs": [item, dict(item, id=412)]},
                {"object": {"sha": SHA}}, {"workflow_runs": [item, dict(item, head_branch="other")]}]) as fake:
            with self.assertRaisesRegex(ValueError, "ambiguous dispatch"):
                self.controller.start("preflight", {})
            self.controller.start("preflight", {})
            self.assertEqual(self.data["runs"], {"preflight": 411})
            self.assertTrue(all(c.kwargs.get("method", "GET") == "GET" for c in fake.call_args_list))

    def test_lost_write_responses(self):
        self.lost = {"git/refs/heads/main", "releases/99"}
        self.execute()
        self.assertEqual(self.data["status"], "DONE")
        self.assertFalse(self.lost)
        for route in ("git/refs/heads/main", "releases/99"):
            self.assertEqual([p for p, _ in self.calls].count(route), 1)

    def test_expired_approval(self):
        self.age = 601
        with self.assertRaisesRegex(ValueError, "expired"):
            self.execute()
        self.assertTrue(self.current["draft"])
        self.assertEqual(self.main, OTHER)

    def test_replaced_asset_before_write(self):
        self.current["assets"][-1]["id"] = 84
        with self.assertRaisesRegex(ValueError, "files replaced"):
            self.execute()
        self.assertEqual(self.main, OTHER)

    def test_no_publish_on_failed_step(self):
        for key in ("preflight", *client.JOBS, "assemble", "stage", "intake", "ready"):
            with self.subTest(key=key):
                self.data.clear()
                self.data.update(version=V, sha=SHA, status="SUBMITTED", runs={}, finished=[])
                self.fail = key
                with self.assertRaises(ValueError):
                    self.execute()
                self.assertTrue(self.current["draft"])
                self.assertEqual(self.main, OTHER)

    def test_stale_draft_and_main(self):
        self.current["updated_at"] = "edited"
        with self.assertRaises(ValueError):
            self.execute()
        self.assertEqual(self.main, OTHER)
        self.current["updated_at"] = "sealed"
        self.main = "d"*40
        with self.assertRaises(ValueError):
            self.execute()
        self.assertTrue(self.current["draft"])

    def test_post_failure_does_not_publish_twice(self):
        self.fail = "public"
        with self.assertRaises(ValueError):
            self.execute()
        self.assertFalse(self.current["draft"])
        self.assertNotEqual(self.data["status"], "DONE")
        with self.assertRaises(ValueError):
            self.execute()
        self.assertEqual([p for p, _ in self.calls].count("releases/99"), 1)


if __name__ == "__main__":
    unittest.main()

