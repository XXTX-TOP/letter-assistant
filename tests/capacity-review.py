"""Read-only Actions check for an unassigned Apple silicon runner. Never issues orders."""
import json
import os
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "script"))
from release_order import REPO, capacity_evidence, require


def main():
    env = os.environ
    require(env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_EVENT_NAME"] == "workflow_dispatch"
            and env["GITHUB_RUN_ATTEMPT"] == "1" and env["RUNNER_ENVIRONMENT"] == "github-hosted",
            "requires a first-attempt GitHub-hosted run")
    old = re.fullmatch(r"([1-9][0-9]{0,18})/1", env["RUNS"])
    require(old, "expected one first-attempt platforms run")
    incident = capacity_evidence(env["VERSION"], env["CANDIDATE"], int(old[1]))
    record = dict(phase="capacity", attempt=1, verifier=env["GITHUB_SHA"], run=int(env["GITHUB_RUN_ID"]),
                  incident=incident)
    Path("stable-evidence.json").write_text(json.dumps(record, indent=2, sort_keys=True) + "\n")
    with open(env["GITHUB_STEP_SUMMARY"], "a", encoding="utf8") as summary:
        print(f'同单容量复核 · v{incident["version"]} · {incident["sha"]}\n\n'
              f'原任务 {incident["failed"]} 的 Apple 芯片作业 {incident["job"]} 未分配运行器，'
              '其余必需作业已通过，未执行的可选作业不计通过。此记录仅允许发布 1 申请重派平台检查，原取消记录仍然有效。\n\n'
              f'受审客户端 SHA-256 为 \x60{incident["client"]}\x60', file=summary)


if __name__ == "__main__":
    main()
