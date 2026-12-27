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
        if name == gate.UPDATE:
            (folder / name).write_bytes((gate.ROOT / "packaging/legacy-updates-1.6.18.json").read_bytes())
        elif name != gate.update_name(V):
            (folder / name).write_bytes(b"x" * 1000001 if name.endswith(".pkg") else name.encode())
    return dict(phase="assemble", run=200, attempt=1, version=V, branch=BRANCH, verifier=SHA,
                inventory={"sha": SHA, "artifacts": build.inventory(folder, V)})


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
                self.assertEqual(len(build.release_files(sealed)), 15)
                (files / "unexpected.docx").write_text("synthetic")
                with self.assertRaises(ValueError):
                    build.release_files(sealed)

    def test_architecture_boundary(self):
        for version, expected in (("1.6.18", ["arm64", "x86_64"]), ("1.6.19", ["arm64"]),
                                  ("1.6.100", ["arm64"]), ("1.7.0", ["arm64"])):
            plan = dict(phase="assemble", version=version, verifier=SHA, run=200, attempt=1,
                        branch=client.version_sha(version, SHA), inventory=dict(sha=SHA, artifacts={
                            k: ({"size": 494, "sha256": gate.ASSETS["LEGACY_SHA"]} if k == gate.UPDATE else
                                {"size": 1000001, "sha256": "a" * 64})
                            for k in gate.ASSETS["names"](version) if k != gate.update_name(version)
                        }))
            payload, _ = client.signature_input(plan, version, SHA, 200)
            self.assertEqual(sorted(gate.load(payload)["files"]), expected)
            self.assertEqual(gate.load(payload)["schema"], 2 if len(expected)==1 else 1)
            if len(expected)==1:
                self.assertEqual(gate.load(payload)["minimumSystemVersion"], "26.0")
                for bad_key in [gate.UPDATE, gate.update_name(version), f"LetterAssistant-{version}-macOS-arm64.pkg"]:
                    invalid = copy.deepcopy(plan)
                    invalid["inventory"]["artifacts"][bad_key] = {"sha256":"a"*64, "size":494}
                    with self.assertRaises(ValueError):
                        client.signature_input(invalid, version, SHA, 200)
            self.assertEqual(len(gate.ASSETS["names"](version)) + 1, 13 + 2 * len(expected))
            self.assertEqual("intel-installer" in gate.origin_bundles(version)["platforms"], len(expected) == 2)
            packages = plan["inventory"]["artifacts"]
            key = f"LetterAssistant-{version}-macOS-x86_64.pkg"
            if key in packages:
                del packages[key]
            else:
                packages[key] = {"size": 1000001, "sha256": "f" * 64}
            with self.assertRaises(ValueError):
                client.signature_input(plan, version, SHA, 200)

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
            (files / gate.update_name(V)).write_bytes(b"only-for-simulated-upload")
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
                self.assertEqual(len(drafts[0]["assets"]), 15)
                drafts[0]["assets"][0]["digest"] = "sha256:" + "b"*64
                with self.assertRaisesRegex(ValueError, "draft collision"):
                    build.upload(env)
                self.assertEqual(len(drafts[0]["assets"]), 15)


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
                            updated_at="sealed", assets=[{"id": i} for i in range(15)])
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
                    base={"tag": "v1.6.13", "main": OTHER}, approved_ids=list(range(15)),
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

