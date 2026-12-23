"""Seal already-built public outputs for verified hosted release assembly."""
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stable_gate as gate


def output(*args):
    return subprocess.check_output(args, cwd=gate.ROOT, text=True).strip()


def main():
    env = os.environ
    gate.require(env.get("RUNNER_ENVIRONMENT") == "github-hosted"
                 and env.get("GITHUB_REPOSITORY") == gate.REPO
                 and env.get("RUNNER_OS") == "Linux" and env.get("RUNNER_ARCH") == "X64",
                 "expected hosted Linux x64 producer")
    workflow, ref = env["GITHUB_WORKFLOW_REF"].split("@", 1)
    gate.require(workflow in (gate.REPO + "/.github/workflows/regression.yml",
                              gate.REPO + "/.github/workflows/release-reuse.yml")
                 and ref == "refs/heads/" + env["GITHUB_REF_NAME"], "unexpected producer workflow")
    sha, tree = output("git", "rev-parse", "HEAD"), output("git", "rev-parse", "HEAD^{tree}")
    gate.require(sha == env["GITHUB_SHA"], "checkout differs from producer")
    version = gate.load((gate.ROOT / ".codex-plugin/plugin.json").read_bytes())["version"]
    target = gate.ROOT / "portable-release"
    target.mkdir()
    files = {}
    for name, source in gate.portable_sources(version).items():
        path = gate.ROOT / "dist" / source
        gate.require(path.is_file() and not path.is_symlink(), "missing tested portable file")
        dest = target / name
        shutil.copyfile(path, dest)
        files[name] = {"size": dest.stat().st_size, "sha256": gate.ASSETS["sha"](dest)}
    manifest = dict(schema=1, sha=sha, tree=tree, version=version, repo=gate.REPO,
                    branch=env["GITHUB_REF_NAME"], workflow=workflow.removeprefix(gate.REPO + "/"),
                    run=gate.number(env["GITHUB_RUN_ID"]), attempt=gate.number(env["GITHUB_RUN_ATTEMPT"]),
                    target="portable", runner=["Linux", "X64"],
                    toolchain={"python": output(sys.executable, "--version"),
                               "node": output("node", "--version"), "machine": platform.machine()}, files=files)
    (target / gate.PORTABLE_MANIFEST).write_text(json.dumps(manifest, sort_keys=True, indent=2) + "\n",
                                               encoding="utf-8")
    gate.summary(f"4 件已构建便携成品 · 原始提交 {sha} · {manifest['run']}/{manifest['attempt']} · "
                 f"{sum(x['size'] for x in files.values())} bytes")


if __name__ == "__main__":
    main()
