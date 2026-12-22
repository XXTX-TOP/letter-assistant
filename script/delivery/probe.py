"""Local and CI receipt adapters. Never retain stdout, env dumps, documents, arguments or tokens."""

from __future__ import annotations

import json
import os
import platform
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

from script.delivery import catalog, results

ENV = os.environ


def temp() -> Path:
    if ENV.get("RUNNER_ENVIRONMENT") != "github-hosted" or ENV.get("GITHUB_REPOSITORY") != catalog.REPO:
        raise ValueError("requires this project's hosted runner")
    return Path(ENV["RUNNER_TEMP"])


def run_case(args: list[str]) -> int:
    # Keep the original command, process environment, console streams and exit status.
    fixed_shell = (
        len(args) == 2
        and args[0] == "bash"
        and args[1]
        in {"tests/desktop.sh", "tests/native.sh", "tests/layout/proof.sh", "tests/mac-installed.sh"}
    )
    if not fixed_shell and (len(args) < 2 or args[0] not in {"python3", "node"}):
        raise ValueError("expected single test command")
    script = next((arg for arg in args[1:] if not arg.startswith("-")), "")
    if not fixed_shell and (
        not re.fullmatch(r"(tests|office)/[a-zA-Z0-9_.-]+(?:/[a-zA-Z0-9_.-]+)*\.(cjs|py|js)", script)
        or ".." in script
    ):
        raise ValueError("expected a test entry point")
    if ENV.get("GITHUB_EVENT_NAME") != "workflow_dispatch" or not ENV.get("GITHUB_REF", "").startswith(
        "refs/heads/codex/"
    ):
        if os.name == "nt":
            return subprocess.run(args, check=False).returncode
        os.execvp(args[0], args)
    folder = temp()
    started = time.monotonic()
    code = subprocess.run(args, check=False).returncode
    item = {
        "name": script,
        "state": "success" if code == 0 else "failure",
        "seconds": round(time.monotonic() - started, 3),
    }
    with (folder / "la-commands.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps(item) + "\n")
    return code if code >= 0 else 128 - code


def job_name(job: str, workflow: str, matrix: dict) -> str:
    if job == "rootfs":
        return f"linux-community / rootfs ({matrix['suite']}, {matrix['arch']})"
    if job == "layout":
        return "linux-community / layout"
    if job == "laboratory" and workflow == "Letter layout and performance":
        return "laboratory / laboratory"
    if not matrix:
        return job
    # Same include order as each declared workflow. No fallback to a similar job.
    keys = {
        "linux-desktop": ["image", "arch", "cpu"],
        "linux-loong": ["arch"],
        "desktop-preview": ["arch", "image"],
        "draft-receipts": ["image", "arch"],
        "verify": ["arch", "runner"],
        "measure": ["arch", "runner"],
        "build": ["arch"],
        "peer": ["os"],
    }[job]
    return job + " (" + ", ".join(str(matrix[k]) for k in keys) + ")"


def environment() -> dict:
    tools = {"python": platform.python_version()}
    for name, args in [
        ("node", ["node", "--version"]),
        ("chrome", ["google-chrome", "--version"]),
        ("poppler", ["pdftotext", "-v"]),
        ("swift", ["swiftc", "--version"]),
        ("rust", ["rustc", "--version"]),
    ]:
        if not shutil.which(args[0]):
            continue
        try:
            p = subprocess.run(
                args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=8, check=False
            )
        except (OSError, subprocess.TimeoutExpired):
            continue
        found = re.search(r"\b(?:v)?[0-9]+(?:\.[0-9]+){1,4}", p.stdout.decode(errors="ignore"))
        if not p.returncode and found:
            tools[name] = found[0]
    for package in ["playwright-core", "playwright", "puppeteer-core"]:
        source = Path("node_modules", package, "package.json")
        if source.is_file():
            tools[package] = json.loads(source.read_text(encoding="utf-8"))["version"]
    return {
        "arch": ENV["RUNNER_ARCH"],
        "os": ENV["RUNNER_OS"],
        "runner": ENV["RUNNER_ENVIRONMENT"],
        "image": ENV.get("ImageOS"),
        "image_version": ENV.get("ImageVersion"),
        "tools": tools,
    }


def record() -> None:
    folder = temp()
    name = job_name(
        ENV["GITHUB_JOB"], ENV["GITHUB_WORKFLOW"], json.loads(ENV.get("LA_MATRIX") or "null") or {}
    )
    commands = folder / "la-commands.jsonl"
    records = [json.loads(s) for s in commands.read_text().splitlines()] if commands.is_file() else []
    perf = folder / "qa-paired.json"
    metrics = json.loads(perf.read_text(encoding="utf-8")) if perf.is_file() else []
    data = {
        "name": name,
        "run": int(ENV["GITHUB_RUN_ID"]),
        "attempt": int(ENV["GITHUB_RUN_ATTEMPT"]),
        "sha": ENV["GITHUB_SHA"],
        "environment": environment(),
        "cases": records,
        "performance": metrics,
    }
    evidence = folder / "la-receipts"
    evidence.mkdir(exist_ok=True)
    (evidence / ("la-" + catalog.digest(name) + ".json")).write_text(
        json.dumps(data, sort_keys=True), encoding="utf-8"
    )


def metadata() -> dict:
    workflow = ENV["GITHUB_WORKFLOW_REF"].split("@")[0].rsplit("/", 1)[-1]
    event = json.loads(Path(ENV["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    inputs = event.get("inputs") or {}
    lane = catalog.lane_for(workflow, inputs)
    return catalog.task(lane, ENV["GITHUB_SHA"], ENV["GITHUB_REF_NAME"], catalog.baseline(lane))


def bundle() -> None:
    # The reporting job is still in progress. Final verification is done against the completed run.
    folder = temp()
    request = metadata()
    run, attempt = int(ENV["GITHUB_RUN_ID"]), int(ENV["GITHUB_RUN_ATTEMPT"])
    records = [
        json.loads(p.read_text(encoding="utf-8")) for p in sorted((folder / "la-in").glob("la-*.json"))
    ]
    raw = json.loads((folder / "la-jobs.json").read_bytes())
    if raw["total_count"] != len(raw["jobs"]):
        raise ValueError("partial job list")
    jobs = [
        {
            "name": j["name"],
            "databaseId": j["id"],
            "status": j["status"],
            "conclusion": j["conclusion"],
            "startedAt": j["started_at"],
            "completedAt": j["completed_at"],
            "steps": j.get("steps", []),
        }
        for j in raw["jobs"]
        if j["name"] != "test-index"
    ]
    proof = {
        "databaseId": run,
        "url": catalog.BASE_URL + str(run),
        "headSha": request["sha"],
        "attempt": attempt,
        "jobs": jobs,
        "status": "in_progress",
    }
    result = results.analyze(request, proof, records, pending=True)
    results.save(folder / "la-index", result)
    summary = result["summary"]
    with Path(ENV["GITHUB_STEP_SUMMARY"]).open("a", encoding="utf-8") as f:
        f.write(f"### 测试索引 · {request['suite']}\n\n")
        f.write(f"必需作业 {summary['total']} 项，成功 {summary['counts'].get('success', 0)} 项。")
        f.write("以整次运行最终状态为准。JSON、JUnit、HTML 见 la-index 附件。\n")
        for p in result["problems"][:8]:
            f.write(f"\n- {p['name']}  {p['state']}  {' / '.join(p['related'])}\n")
        if result["missing_environments"]:
            f.write("\n缺环境凭据 " + ", ".join(result["missing_environments"]) + "\n")
    # An incomplete receipt cannot make a green check. Upload its failure diagnostics regardless.
    if not result["checks_complete"]:
        raise SystemExit("checks or evidence incomplete")


if __name__ == "__main__":
    if sys.argv[1] == "case":
        raise SystemExit(run_case(sys.argv[2:]))
    {"record": record, "bundle": bundle}[sys.argv[1]]()
