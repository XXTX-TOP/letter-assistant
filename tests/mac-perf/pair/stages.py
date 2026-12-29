"""Single-build input breakdown. Never substitute this for the dual-VM proof."""
import json
import math
import os
from pathlib import Path
import platform
import re
import runpy
import sys
import tempfile

HERE = Path(__file__).resolve().parent
common = runpy.run_path(str(HERE / "run.py"))
require, capture = common["require"], common["capture"]
N = 20
METRICS = ("event", "queue", "paint", "throughPaint", "frame", "next", "inputToDOM", "inputToFrame")
PROOFS = ("caretMatch", "previewMatch", "draftMatch", "fullMatch")
POLICIES = ("product", "timer", "message", "microtask")
SCENARIOS = ((50, "end"), (100, "end"), (100, "middle"))


def source(root):
    env = dict(GITHUB_ACTIONS="true", GITHUB_EVENT_NAME="pull_request", GITHUB_RUN_ATTEMPT="1",
               GITHUB_REPOSITORY=common["REPO"], GITHUB_REPOSITORY_ID="1494600358",
               GITHUB_ACTOR="XXTX-TOP", GITHUB_ACTOR_ID="69441812", GITHUB_TRIGGERING_ACTOR="XXTX-TOP",
               GITHUB_JOB="stages", RUNNER_ENVIRONMENT="self-hosted",
               RUNNER_ARCH="ARM64", RUNNER_OS="macOS", LETTER_MAC_ISOLATED="1")
    require(all(os.getenv(k) == v for k, v in env.items()) and sys.platform == "darwin"
            and os.getenv("RUNNER_NAME") in ("letter-mac-arm64-isolated-pr-1", "letter-mac-arm64-isolated-pr-2")
            and platform.machine() == "arm64"
            and capture("/usr/sbin/sysctl", "-n", "hw.model").startswith("VirtualMac"), "runner")
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_bytes())
    pr = event["pull_request"]
    require(pr["number"] == event["number"] and os.getenv("GITHUB_REF") == f"refs/pull/{pr['number']}/merge"
            and event["action"] in ("opened", "synchronize")
            and event["sender"]["id"] == pr["user"]["id"] == 69441812
            and all(pr[k]["repo"]["id"] == 1494600358 and pr[k]["repo"]["full_name"] == common["REPO"]
                    and pr[k]["ref"] == os.getenv("GITHUB_" + k.upper() + "_REF") for k in ("head", "base"))
            and re.fullmatch("codex/mac-input-stages-[a-z0-9-]+", pr["head"]["ref"])
            and re.fullmatch("main|codex/mac-perf-[a-z0-9-]+", pr["base"]["ref"]), "event")
    base, head, merge = pr["base"]["sha"], pr["head"]["sha"], os.environ["GITHUB_SHA"]
    require(all(re.fullmatch("[0-9a-f]{40}", s) for s in (base, head, merge))
            and Path(capture("git", "rev-parse", "--show-toplevel")) == root
            and capture("git", "rev-parse", "HEAD") == merge
            and not capture("git", "status", "--porcelain", "-uno"), "checkout")
    header = capture("git", "--no-replace-objects", "cat-file", "commit", merge).split("\n\n", 1)[0]
    require(re.findall(r"^parent (.*)$", header, re.M) == [base, head], "parents")
    return dict(base=base, head=head, merge=merge)


def validate(raw):
    """Whitelist shapes, recheck phase arithmetic, and discard all host-specific fields."""
    require(raw.get("schema") == 2 and raw.get("hosted") is True and not raw.get("failure")
            and raw.get("runnerEnvironment") == "self-hosted", "response")
    rows = raw["observations"]
    plan = [(pages, position, i+1, POLICIES[(i+j) % len(POLICIES)]) for pages, position in SCENARIOS
            for i in range(len(POLICIES)) for j in range(len(POLICIES))]
    require(isinstance(rows, list) and len(rows) == len(plan), "missing observation")
    for row, spec in zip(rows, plan):
        require(set(row) == {"pages", "position", "round", "policy", "values", "editPage", "pagesAfter", *PROOFS}
                and tuple(row[k] for k in ("pages", "position", "round", "policy")) == spec
                and all(type(row[k]) is int for k in ("pages", "round", "editPage", "pagesAfter"))
                and row["pagesAfter"] == row["pages"] and 0 < row["editPage"] <= row["pages"]
                and all(row[p] is True for p in PROOFS)
                and isinstance(row["values"], list) and len(row["values"]) == N, "series")
        for item in row["values"]:
            require(set(item) == {*METRICS, "prompt", "forced"}
                    and all(type(item[k]) in (int, float) and math.isfinite(item[k])
                            and 0 <= item[k] <= 30000 for k in METRICS)
                    and all(type(item[k]) is bool for k in ("prompt", "forced"))
                    and (not item["forced"] or (item["prompt"] and row["policy"] in ("message", "microtask")))
                    and math.isclose(sum(item[k] for k in ("event", "queue", "paint")),
                                     item["throughPaint"], abs_tol=1e-6)
                    and item["throughPaint"] <= item["frame"] <= item["next"]
                    and item["inputToDOM"] <= item["inputToFrame"] <= item["frame"], "phase")
    controls = raw.get("controls")
    require(isinstance(controls, list) and len(controls) == 2, "missing control")
    for row, (mode, count) in zip(controls, (("burst", 20), ("composition", 1))):
        require(isinstance(row, dict) and set(row) == {"mode", "count", "editPage", "pagesAfter", *PROOFS}
                and row["mode"] == mode and type(row["count"]) is int and row["count"] == count
                and all(type(row[k]) is int and row[k] == 100 for k in ("editPage", "pagesAfter"))
                and all(row[k] is True for k in PROOFS), "control")
    steps = raw["clockStepsMs"]
    require(isinstance(steps, list) and len(steps) <= 8
            and all(type(x) in (int, float) and math.isfinite(x) and 0 < x < 30000 for x in steps), "clock")
    return dict(observations=rows, controls=controls, clockStepsMs=steps)


def program():
    config = dict(stages=True, pages=[50, 100], samples=N, warmup=2, burst=20)
    return ("const pairConfig=" + json.dumps(config) + ";\n" + (HERE / "stages.js").read_text("utf8")
            + (HERE / "appkit.js").read_text("utf8"))


def main():
    root = Path.cwd().resolve()
    require(root == HERE.parents[2], "directory")
    revision = source(root)
    out = Path(os.environ["RUNNER_TEMP"]) / "input-stages"
    require(out.is_absolute() and not os.path.lexists(out), "output")
    out.mkdir(mode=0o700)
    with tempfile.TemporaryDirectory(prefix="letter-input-stages-") as tmp:
        work = Path(tmp).resolve()
        common["build_programs"](root, (("candidate", root),), work)
        (work / "appkit.js").write_text(program(), encoding="utf8")
        raw = work / "trace.json"
        cmd = [work / "probe", work / "candidate" / "LetterAssistant.html", work / "appkit.js", raw]
        common["measure"](cmd, out / "probe.resources.json")
        safe = validate(json.loads(raw.read_bytes()))
        common["save"](out / "stages.json", dict(schema=2, diagnosisOnly=True, **revision,
                       programSHA256=common["program_id"](cmd), **safe))
        count = len(safe["observations"])
        print(f"Timing diagnostics only. {count} restores, {N*count} samples, burst and composition verified.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("Diagnostic refused:", str(exc) if isinstance(exc, common["Rejected"]) else common["safe_failure"](exc))
        raise SystemExit(1) from None
