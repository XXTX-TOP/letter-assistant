"""Read existing Apple Silicon results or recheck one part on a hosted Mac."""
import argparse
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
RUNS = "https://github.com/XXTX-TOP/letter-assistant/actions/runs"
CHECKS = {
    "protocol": ("peer (macos-26)", "Validate the peer with disposable keys and loopback connections"),
    "install": ("mac-lan (macos-26, arm64)", "Install, verify signatures and launch the isolated LAN edition"),
}


def passed(record):
    return record.get("status") == "completed" and record.get("conclusion") == "success"


def report(run, expected, branch, commit, only):
    # A successful workflow alone is insufficient. A dispatch without package=true
    # can be green with both installer jobs skipped. Never borrow a prior attempt.
    base = f"{RUNS}/{expected}"
    attempt = run["attempt"]
    if (run["databaseId"] != expected or run["headBranch"] != branch
            or not re.fullmatch("[0-9a-f]{40}", commit) or run["headSha"] != commit
            or run["workflowName"] != "Desktop collaboration"
            or not isinstance(attempt, int) or attempt < 1
            or run["url"] not in (base, f"{base}/attempts/{attempt}")):
        raise ValueError("wrong run")
    print(f"{branch} {commit}  第 {attempt} 次  {base}/attempts/{attempt}")
    ok = True
    for part, (name, step) in CHECKS.items():
        if only not in (part, "both"):
            continue
        matches = [job for job in run["jobs"] if job["name"] == name]
        if len(matches) != 1:
            print(part, "缺少任务或存在多个结果")
            ok = False
            continue
        job = matches[0]
        link = f"{base}/job/{job['databaseId']}"
        if job["url"] != link or not isinstance(job["databaseId"], int):
            raise ValueError("wrong job")
        steps = [s for s in (job.get("steps") or []) if s["name"] == step]
        if passed(job) and len(steps) == 1 and passed(steps[0]):
            print(part, "通过", link)
        else:
            state = job.get("conclusion") or job.get("status")
            if not job.get("steps") and state == "cancelled":
                state = "已取消，未记录任何执行步骤"
            elif passed(job):
                state = "未获得必需步骤的成功记录"
            print(part, "未通过验证", state, link)
            ok = False
    return 0 if ok else 1


def recheck(part):
    # No dispatches, retries, package builds or installations on the user's Mac.
    required = {"GITHUB_ACTIONS": "true", "RUNNER_ENVIRONMENT": "github-hosted",
                "RUNNER_OS": "macOS", "RUNNER_ARCH": "ARM64"}
    if (any(os.getenv(k) != v for k, v in required.items()) or platform.system() != "Darwin"
            or platform.machine() != "arm64" or os.geteuid() == 0):
        sys.exit("仅限 GitHub 托管的 Apple 芯片 Mac。查看已有结果请用 report。")
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    if not re.fullmatch("[0-9a-f]{40}", sha) or sha != os.getenv("GITHUB_SHA"):
        sys.exit("当前检出的提交与托管任务不一致。")
    print(f"Apple {part} {sha}", flush=True)
    if part == "protocol":
        env = dict(os.environ, GOTOOLCHAIN="local", GOPROXY="off")
        subprocess.run(["node", "tests/peer-fixtures.cjs"], cwd=ROOT, check=True, env=env)
        subprocess.run(["go", "vet", "./..."], cwd=ROOT / "collab", check=True, env=env)
        subprocess.run(["go", "test", "-timeout", "90s", "-count", "1", "-v", "./..."],
                       cwd=ROOT / "collab", check=True, env=env)
    else:
        check = ROOT / "tests/peer-installed-mac.sh"
        packages = list((ROOT / "dist").glob("LetterAssistant-*-lan.1-macOS-arm64.pkg"))
        if (not check.is_file() or len(packages) != 1 or not packages[0].is_file()
                or packages[0].is_symlink()):
            sys.exit("待验。需要原协作版安装检查脚本和本次托管构建的唯一 ARM64 协作版包。")
        subprocess.run(["bash", str(check), str(packages[0]), "arm64"], cwd=ROOT, check=True)
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="action", required=True)
    check = sub.add_parser("report", help="Read one gh run view JSON object from stdin. No network.")
    check.add_argument("--run", type=int, required=True)
    check.add_argument("--branch", required=True)
    check.add_argument("--commit", required=True)
    check.add_argument("--only", choices=(*CHECKS, "both"), default="both")
    for part in CHECKS:
        sub.add_parser(part, help="GitHub-hosted Apple Silicon runner only.")
    args = p.parse_args()
    if args.action != "report":
        return recheck(args.action)
    try:
        return report(json.load(sys.stdin), args.run, args.branch, args.commit, args.only)
    except (ValueError, KeyError, TypeError, AttributeError):
        p.error("运行、分支、提交、工作流或检查记录不匹配，不能据此判定通过。")


if __name__ == "__main__":
    sys.exit(main())
