"""Read-only replay against a previously released complete hosted build. Never issue a draft."""
import os
import re
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "script"))
import stable_build as build
import stable_gate as gate


def replay_inputs(plan, folder):
    version = plan["version"]
    sha = plan["inventory"]["sha"]
    commit = gate.api("git/commits/" + sha)
    tree = commit["tree"]["sha"]
    gate.require(commit["sha"] == sha and re.fullmatch("[0-9a-f]{40}", tree), "wrong rehearsal commit or tree")
    plan["inventory"]["tree"] = tree
    # Only the pinned 1.6.16 matrix predates portable artifacts. Never rebuild a
    # newer tag from the verifier's checkout, even if the original archive expired.
    rebuild = sha == gate.HISTORICAL_SHA and version == "1.6.16"
    plan["inventory"]["artifacts"] = build.build(plan, folder, historical_rehearsal=rebuild)
    gate.suite(plan, soak=True, historical_rehearsal=True)
    # Since 1.6.19 the old feed is already a pinned unsigned input. Keep it intact.
    for name in (gate.update_name(version), gate.SUMS):
        with (folder / name).open("xb") as output:
            output.write(gate.public(f"https://github.com/{gate.REPO}/releases/download/v{version}/{name}"))


def main():
    gate.require(os.environ["GITHUB_REPOSITORY"] == gate.REPO and
                 os.environ["RUNNER_ENVIRONMENT"] == "github-hosted", "hosted only")
    version = gate.load((gate.ROOT / ".codex-plugin/plugin.json").read_bytes())["version"]
    release = gate.api("releases/tags/v" + version)
    tag = release["tag_name"]
    gate.require(tag == "v" + version and not release["draft"] and not release["prerelease"],
                 "expected a published stable tag")
    sha = gate.ref("tags/" + tag)
    plan = dict(version=version, inventory={"sha": sha}, runs=gate.run_list(os.environ["RUNS"]))
    gate.suite(plan, historical_rehearsal=True)
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / "files"
        replay_inputs(plan, folder)
        plan["seal"] = gate.ASSETS["sha"](folder / gate.SUMS)
        gate.ASSETS["verify_release"]({"tagName": tag, "assets": release["assets"]},
                                      (folder / gate.SUMS).read_bytes(), version)
        gate.require(build.notes(version).startswith("## 工作联系函助手 " + version), "release notes absent")
        with patch.object(build, "OUT", folder):
            build.release_files(plan)
        build.command("packaging/sign_updates.py", "--verify", "--dist", str(folder))
    gate.summary(f"只读复演 {tag} · 来源提交 {sha} · {len(plan['inventory']['artifacts'])} 件重新组装，{len(release['assets'])} 件与已发布校验表一致。"
                 "仅复用既有托管记录。未创建草稿、签名、标签或变更正式渠道。")


if __name__ == "__main__":
    main()
