#!/usr/bin/env python3
"""Bounded, default-branch-only Actions backlog reconciliation."""
import datetime as dt
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

ACTIVE = {"queued", "in_progress", "waiting", "requested", "pending"}
PLATFORMS = ("linux-x64", "linux-arm64", "windows-x64", "windows-arm64", "mac-arm64", "mac-x64")
# A full stress run is deliberately limited to one platform per dispatch.
WORKLOADS = tuple((p, s) for s in ("projects", "letters") for p in PLATFORMS)
MAX_ACTIVE = 8
MAX_RETRIES = 2
MIN_AGE = dt.timedelta(minutes=20)


def timestamp(value):
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00"))


def retry_candidates(prs, runs_by_pr, now):
    result = []
    for pr in prs:
        if (pr["head"].get("repo") or {}).get("full_name") != pr["base"]["repo"]["full_name"]:
            continue
        if pr.get("mergeable") is False:
            continue
        latest = {}
        active = set()
        for run in runs_by_pr[pr["number"]]:
            if run["head_sha"] != pr["head"]["sha"] or run["event"] != "pull_request":
                continue
            key = run["workflow_id"]
            if run["status"] in ACTIVE:
                active.add(key)
            if key not in latest or run["id"] > latest[key]["id"]:
                latest[key] = run
        labels = {i["name"] for i in pr.get("labels", [])}
        for key, run in latest.items():
            if key in active or run["status"] != "completed" or run["run_attempt"] != 1:
                continue
            # Never retry deterministic failures or manual cancellation by default.
            if run["conclusion"] != "timed_out" and not (
                run["conclusion"] == "cancelled" and "ci:retry-interrupted" in labels
            ):
                continue
            if now - timestamp(run["updated_at"]) < MIN_AGE:
                continue
            if pr["draft"] and "ci:retry-interrupted" not in labels:
                continue
            priority = 0 if "ci:priority" in labels else 1 if not pr["draft"] else 2
            result.append((priority, timestamp(run["updated_at"]), pr["number"], run["id"]))
    return sorted(result)


def superseded_runs(prs, runs_by_pr, active):
    """Only queued PR runs with an existing newer check of the same workflow."""
    result = []
    for pr in prs:
        head = pr["head"]
        if (head.get("repo") or {}).get("full_name") != pr["base"]["repo"]["full_name"]:
            continue
        current = {r["workflow_id"] for r in runs_by_pr[pr["number"]]
                   if r["head_sha"] == head["sha"] and r["event"] == "pull_request"
                   and (r["status"] in ACTIVE or r["conclusion"] == "success")}
        for r in active.values():
            if (r["event"] == "pull_request" and r["status"] == "queued"
                    and r["head_branch"] == head["ref"] and r["head_sha"] != head["sha"]
                    and r["workflow_id"] in current
                    and (r.get("head_repository") or {}).get("full_name") == head["repo"]["full_name"]):
                result.append((pr["number"], r["id"], r["workflow_id"]))
    return sorted(set(result))


def select_quality(history, sha, active_count, pending_ready, budget):
    if active_count or pending_ready or budget <= 0:
        return None
    prefix = "quality/"
    used = {r.get("display_title", "") for r in history if r["head_sha"] == sha}
    for p, s in WORKLOADS:
        if prefix + p + "/" + s + "/" + sha not in used:
            return p, s
    return None


def api(path, method="GET", payload=None, token=None):
    request = urllib.request.Request(
        os.environ.get("GITHUB_API_URL", "https://api.github.com") + path,
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"Authorization": "Bearer " + (token or os.environ["GH_TOKEN"]),
                 "Accept": "application/vnd.github+json",
                 "X-GitHub-Api-Version": "2022-11-28",
                 "Content-Type": "application/json"},
        method=method,
    )
    with urllib.request.urlopen(request, timeout=25) as response:
        data = response.read()
        return json.loads(data) if data else None


def pages(path, key=None, max_pages=10):
    for page in range(1, max_pages + 1):
        sep = "&" if "?" in path else "?"
        data = api(f"{path}{sep}per_page=100&page={page}")
        rows = data[key] if key else data
        yield from rows
        if len(rows) < 100:
            return
    raise RuntimeError("Pagination cap reached; scheduler will not dispatch on incomplete data")


def env_int(name, default, ceiling):
    return max(0, min(ceiling, int(os.environ.get(name) or default)))


def main():
    repo = "/repos/" + os.environ["GITHUB_REPOSITORY"]
    default = api(repo)["default_branch"]
    if os.environ["GITHUB_REF"] != "refs/heads/" + default:
        raise RuntimeError("Mutations are restricted to the default branch")
    sha = api(repo + "/git/ref/heads/" + urllib.parse.quote(default, safe=""))["object"]["sha"]
    now = dt.datetime.now(dt.timezone.utc)
    active = {}
    for status in sorted(ACTIVE):
        for run in pages(repo + "/actions/runs?status=" + status, "workflow_runs"):
            if str(run["id"]) != os.environ["GITHUB_RUN_ID"]:
                active[run["id"]] = run
    prs = list(pages(repo + "/pulls?state=open"))
    runs_by_pr = {}
    pending_ready = False
    lines = ["## CI queue report", f"Open PRs: {len(prs)}; active workflow runs: {len(active)}",
             "", "| PR | State | Current-head workflow runs | Active | Non-success terminal |",
             "|---|---|---:|---:|---:|"]
    for pr in prs:
        n = pr["number"]
        runs = list(pages(repo + "/actions/runs?event=pull_request&head_sha=" + pr["head"]["sha"], "workflow_runs"))
        runs_by_pr[n] = runs
        latest = {}
        for r in runs:
            if r["workflow_id"] not in latest or r["id"] > latest[r["workflow_id"]]["id"]:
                latest[r["workflow_id"]] = r
        active_count = sum(r["status"] in ACTIVE for r in latest.values())
        terminal = sum(r["status"] == "completed" and r["conclusion"] not in ("success", "skipped", "neutral") for r in latest.values())
        if not pr["draft"] and (not latest or active_count):
            pending_ready = True
        lines.append(f"| #{n} | {'draft' if pr['draft'] else 'ready'} | {len(latest)} | {active_count} | {terminal} |")
    lines += ["", "No runs may mean a path filter, conflict, approval requirement or missing trigger; not treated as passing.",
              "Current-head queued runs are not duplicated or cancelled. Required checks are never replaced."]
    limit = min(MAX_RETRIES, env_int("CI_RETRY_LIMIT", 1, MAX_RETRIES), max(0, MAX_ACTIVE - len(active)))
    candidates = retry_candidates(prs, runs_by_pr, now)
    lines.append(f"Eligible interrupted runs: {len(candidates)}; retry slots: {limit}")
    apply = os.environ.get("CI_APPLY") == "true"
    stale = superseded_runs(prs, runs_by_pr, active)
    lines.append(f"Superseded queued runs: {len(stale)} (only same workflow with current-head evidence)")
    for n, run_id, workflow_id in stale[:3]:
        pr = api(repo + f"/pulls/{n}")
        old = api(repo + f"/actions/runs/{run_id}")
        current_runs = list(pages(repo + "/actions/runs?event=pull_request&head_sha=" + pr["head"]["sha"], "workflow_runs"))
        if not superseded_runs([pr], {n: current_runs}, {run_id: old}) or pr["state"] != "open":
            continue
        lines.append(f"{'Cancel' if apply else 'Would cancel'} superseded run {run_id} for #{n}")
        if apply:
            api(repo + f"/actions/runs/{run_id}/cancel", "POST", {})
    # Race check: ensure the PR is still open and the same head is current immediately before retry.
    retried = 0
    for _, _, n, run_id in candidates[:limit]:
        current = api(repo + f"/pulls/{n}")
        run = api(repo + f"/actions/runs/{run_id}")
        if current["state"] != "open" or current["head"]["sha"] != run["head_sha"] or run["status"] != "completed" or run["run_attempt"] != 1:
            continue
        lines.append(f"{'Retry' if apply else 'Would retry'} #{n}: [run {run_id}](https://github.com/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{run_id})")
        if apply:
            api(repo + f"/actions/runs/{run_id}/rerun-failed-jobs", "POST", {})
            retried += 1
    # Optional stress is hosted-only and uses standard runners; no new paid capacity.
    # The cap counts dispatches in the rolling 24-hour interval, not dollars.
    since = (now - dt.timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    quality_path = repo + "/actions/workflows/continuous-quality.yml/runs"
    recent = list(pages(quality_path + "?created=" + urllib.parse.quote(">=" + since), "workflow_runs"))
    same_sha = list(pages(quality_path + "?head_sha=" + sha, "workflow_runs"))
    budget = env_int("CI_QUALITY_DAILY_LIMIT", 0, 4) - len(recent)
    task = select_quality(same_sha, sha, len(active) + retried + bool(candidates), pending_ready, budget)
    if task:
        p, scenario = task
        lines.append(f"{'Dispatch' if apply else 'Would dispatch'} quality: {p} / {scenario}")
        if apply:
            api(repo + "/actions/workflows/continuous-quality.yml/dispatches", "POST",
                {"ref": default, "inputs": {"platform": p, "scenario": scenario, "revision": sha}})
    else:
        lines.append("No background dispatch: budget, backlog or unique revision coverage gate.")
    text = "\n".join(lines) + "\n"
    print(text)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
        f.write(text)


def self_test():
    sha = "a" * 40
    now = dt.datetime(2026, 1, 2, tzinfo=dt.timezone.utc)
    pr = {"number": 1, "head": {"sha": sha, "repo": {"full_name": "x/y"}},
          "base": {"repo": {"full_name": "x/y"}}, "draft": False}
    r = dict(id=4, workflow_id=3, head_sha=sha, event="pull_request", status="completed",
             conclusion="timed_out", run_attempt=1, updated_at="2026-01-01T00:00:00Z")
    assert len(retry_candidates([pr], {1: [r]}, now)) == 1
    for change in (dict(conclusion="failure"), dict(conclusion="cancelled"),
                   dict(run_attempt=2), dict(head_sha="old"), dict(status="queued")):
        assert not retry_candidates([pr], {1: [dict(r, **change)]}, now)
    assert not retry_candidates([pr], {1: [r, dict(r, id=5, status="queued")]}, now)
    assert not retry_candidates([dict(pr, draft=True)], {1: [r]}, now)
    pr["head"]["ref"] = "branch"
    old = dict(r, id=3, head_sha="old", head_branch="branch", status="queued",
               head_repository={"full_name": "x/y"})
    assert superseded_runs([pr], {1: [dict(r, status="queued")]}, {3: old}) == [(1, 3, 3)]
    assert not superseded_runs([pr], {1: [r]}, {3: old})
    assert not superseded_runs([pr], {1: [dict(r, status="queued")]}, {3: dict(old, status="in_progress")})
    assert select_quality([], sha, 0, False, 1) == WORKLOADS[0]
    history = [dict(head_sha=sha, display_title="quality/" + "/".join(WORKLOADS[0]) + "/" + sha)]
    assert select_quality(history, sha, 0, False, 1) == WORKLOADS[1]
    assert select_quality([], sha, 1, False, 1) is None
    assert select_quality([], sha, 0, True, 1) is None
    assert select_quality([], sha, 0, False, 0) is None
    print("queue manager tests passed")


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        self_test()
    else:
        main()
