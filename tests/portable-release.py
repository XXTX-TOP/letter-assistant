"""Prove reuse fails closed; optionally exercise an actual cross-job hosted artifact."""
import copy
import io
import json
import os
import runpy
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "script"))
import stable_gate as gate
import stable_build as build

VERSION, SHA, TREE = "1.7.0", "a" * 40, "b" * 40
PLAN = {"version": VERSION, "branch": "codex/ship-example",
        "inventory": {"sha": SHA, "tree": TREE}, "runs": {"regression": [101, 2]}}
FILES = {name: name.encode() for name in gate.portable_sources(VERSION)}
ORIGIN = dict(schema=1, sha=SHA, tree=TREE, version=VERSION, repo=gate.REPO,
              branch=PLAN["branch"], workflow=".github/workflows/regression.yml", run=101, attempt=2,
              target="portable", runner=["Linux", "X64"],
              toolchain={"python": "Python 3.12.1", "node": "v22.1.0", "machine": "x86_64"},
              files={name: {"size": len(data), "sha256": gate.fingerprint(data)} for name, data in FILES.items()})


def zipped(origin, files=FILES):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(gate.PORTABLE_MANIFEST, json.dumps(origin))
        for name, data in files.items():
            z.writestr(name, data)
    return zipfile.ZipFile(io.BytesIO(buf.getvalue()))


class RehearsalInputs(unittest.TestCase):
    def setUp(self):
        self.replay = runpy.run_path(str(Path(__file__).with_name("rehearse-release.py")))["replay_inputs"]

    def test_versioned_feeds_and_portable_source(self):
        old, new = "LetterAssistant-Updates.json", "LetterAssistant-Mac26-Updates.json"
        for version, sha, feed, rebuild in (("1.6.16", gate.HISTORICAL_SHA, old, True),
                                           ("1.6.18", SHA, old, False), ("1.6.19", SHA, new, False)):
            plan = dict(version=version, inventory={"sha": sha})
            with self.subTest(version=version), tempfile.TemporaryDirectory() as tmp, \
                    patch.object(gate, "api", return_value={"sha": sha, "tree": {"sha": TREE}}), \
                    patch.object(build, "build", return_value={}) as assemble, patch.object(gate, "suite") as suite, \
                    patch.object(gate, "public", return_value=b"synthetic") as download:
                folder = Path(tmp)
                if feed == new:
                    (folder / old).write_bytes(b"pinned")
                self.replay(plan, folder)
                self.assertEqual(plan["inventory"]["tree"], TREE)
                assemble.assert_called_once_with(plan, folder, historical_rehearsal=rebuild)
                suite.assert_called_once_with(plan, soak=True, historical_rehearsal=True)
                self.assertEqual([c.args[0] for c in download.call_args_list],
                                 [f"https://github.com/{gate.REPO}/releases/download/v{version}/{name}"
                                  for name in (feed, gate.SUMS)])
                if feed == new:
                    self.assertEqual((folder / old).read_bytes(), b"pinned")

    def test_wrong_source_or_missing_archive_never_rebuilds(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(gate, "api") as api, \
                patch.object(build, "build", side_effect=ValueError("expired")) as assemble, \
                patch.object(gate, "public") as download:
            plan = dict(version="1.6.19", inventory={"sha": SHA})
            api.return_value = {"sha": TREE, "tree": {"sha": TREE}}
            with self.assertRaisesRegex(ValueError, "wrong rehearsal"):
                self.replay(plan, Path(tmp))
            assemble.assert_not_called()
            api.return_value = {"sha": SHA, "tree": {"sha": TREE}}
            with self.assertRaisesRegex(ValueError, "expired"):
                self.replay(plan, Path(tmp))
            assemble.assert_called_once_with(plan, Path(tmp), historical_rehearsal=False)
            download.assert_not_called()


class Portable(unittest.TestCase):
    def test_exact_copy(self):
        with tempfile.TemporaryDirectory() as tmp, zipped(ORIGIN) as z:
            target = Path(tmp)
            self.assertEqual(gate.portable_members(PLAN, z, target), ORIGIN)
            self.assertEqual({p.name: p.read_bytes() for p in target.iterdir()}, FILES)

    def test_wrong_identity(self):
        for key, wrong in (("sha", "c" * 40), ("tree", "c" * 40), ("run", 102), ("attempt", 1),
                           ("runner", ["Linux", "ARM64"]), ("target", "windows"), ("version", "1.7.1"),
                           ("branch", "main"), ("repo", "other/letter-assistant"),
                           ("workflow", ".github/workflows/cloud.yml"), ("schema", True),
                           ("toolchain", {"python": "Python 3.12.1", "node": "v22.1.0", "machine": "aarch64"})):
            with self.subTest(key=key), tempfile.TemporaryDirectory() as tmp, zipped(dict(ORIGIN, **{key: wrong})) as z:
                with self.assertRaises(ValueError):
                    gate.portable_members(PLAN, z, Path(tmp))
                self.assertFalse(list(Path(tmp).iterdir()))

    def test_missing_extra_and_corruption(self):
        name = next(iter(FILES))
        missing = dict(FILES)
        del missing[name]
        wrong_manifest = copy.deepcopy(ORIGIN)
        wrong_manifest["files"][name]["sha256"] = "c" * 64
        for origin, files in ((ORIGIN, missing), (ORIGIN, dict(FILES, extra=b"extra")),
                              (ORIGIN, dict(FILES, **{name: FILES[name][::-1]})),
                              (wrong_manifest, FILES)):
            with tempfile.TemporaryDirectory() as tmp, zipped(origin, files) as z:
                with self.assertRaises(ValueError):
                    gate.portable_members(PLAN, z, Path(tmp))
                self.assertFalse(list(Path(tmp).iterdir()))

    def test_archive_source_and_digest(self):
        item = dict(name="portable-release-2", expired=False, size_in_bytes=3, id=54,
                    digest="sha256:" + gate.fingerprint(b"bad"),
                    workflow_run={"id": 101, "head_sha": SHA, "head_branch": PLAN["branch"]})
        for wrong in (dict(item, workflow_run={"id": 101, "head_sha": TREE, "head_branch": PLAN["branch"]}),
                      dict(item, digest="sha256:" + "c" * 64), dict(item, expired=True)):
            with patch.object(gate, "api", side_effect=[{"total_count": 1, "artifacts": [wrong]}, b"bad"]):
                with self.assertRaises(ValueError):
                    gate.archive(101, item["name"], SHA, PLAN["branch"])
        with patch.object(gate, "api", return_value={"total_count": 0, "artifacts": []}):
            with self.assertRaises(ValueError):
                gate.archive(101, item["name"], SHA, PLAN["branch"])

    def test_assembly_has_no_rebuild_fallback(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(gate, "origins"), \
                patch.object(gate, "portable_release", side_effect=ValueError("missing archive")), \
                patch.object(build, "command") as command:
            with self.assertRaisesRegex(ValueError, "missing archive"):
                build.build(copy.deepcopy(PLAN), Path(tmp) / "out")
            command.assert_not_called()


def hosted():
    env = os.environ
    gate.require(env.get("RUNNER_ENVIRONMENT") == "github-hosted" and env.get("GITHUB_REPOSITORY") == gate.REPO,
                 "hosted rehearsal only")
    rid, attempt = gate.number(env["GITHUB_RUN_ID"]), gate.number(env["GITHUB_RUN_ATTEMPT"])
    tree = subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], text=True).strip()
    version = gate.load((gate.ROOT / ".codex-plugin/plugin.json").read_bytes())["version"]
    plan = dict(version=version, branch=env["GITHUB_REF_NAME"],
                inventory={"sha": env["GITHUB_SHA"], "tree": tree},
                runs={"release-reuse": [rid, attempt]})
    with tempfile.TemporaryDirectory() as tmp, gate.archive(rid, f"portable-release-{attempt}",
            plan["inventory"]["sha"], plan["branch"]) as z:
        out = Path(tmp)
        doc = gate.portable_members(plan, z, out, workflow="release-reuse")
        gate.require(all(gate.ASSETS["sha"](out / name) == info["sha256"] for name, info in doc["files"].items()),
                     "rehearsal copy differs")
        gate.summary(f"只读跨任务复用成功：4 件成品、{sum(x['size'] for x in doc['files'].values())} 字节；"
                     "消费任务未调用任何编译/打包脚本，未生成发布回执或调用发布接口。")


if __name__ == "__main__":
    if sys.argv[1:] == ["--hosted"]:
        hosted()
    else:
        unittest.main()
