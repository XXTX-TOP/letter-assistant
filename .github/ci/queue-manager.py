#!/usr/bin/env python3
"""Bounded, default-branch-only Actions backlog reconciliation."""
import datetime as dt
import json
import os
import re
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


# Explicit opt-in only. Publishing, signing, deployment and unknown workflows
# are never targets, even when a run reports the pull_request event.
PR_CHECKS = {".github/workflows/regression.yml"}


def positive(value):
    return type(value) is int and value > 0


def local_pr(pr):
    head, base = pr.get("head") or {}, pr.get("base") or {}
    source, target = head.get("repo") or {}, base.get("repo") or {}
    return (positive(pr.get("number")) and pr.get("state") == "open"
            and type(pr.get("draft")) is bool and pr.get("mergeable") is not False
            and positive(target.get("id")) and source.get("id") == target["id"]
            and source.get("full_name") == target.get("full_name") == os.environ.get("GITHUB_REPOSITORY")
            and bool(target.get("full_name"))
            and all(side.get("ref") and side.get("sha") for side in (head, base)))


def _linked(pr, run, *, current=True):
    """A SHA or branch is not an owner. Require exactly one matching PR link."""
    links = run.get("pull_requests")
    if (not isinstance(links, list) or len(links) != 1 or not isinstance(links[0], dict)
            or links[0].get("number") != pr["number"] or run.get("event") != "pull_request"
            or not run.get("head_sha")
            or (run["head_sha"] == pr["head"]["sha"]) != current
            or run.get("head_branch") != pr["head"]["ref"]
            or not all(positive(run.get(k)) for k in ("id", "workflow_id", "run_number", "run_attempt"))):
        return False
    for side, key in (("head", "head_repository"), ("base", "repository")):
        expected = pr[side]["repo"]
        actual = run.get(key) or {}
        link = links[0].get(side) or {}
        linked_repo = link.get("repo") or {}
        # Compact run links may supply only the repository id.
        if (actual.get("full_name") != expected["full_name"] or actual.get("id") != expected["id"]
                or linked_repo.get("id") != expected["id"]
                or linked_repo.get("full_name", expected["full_name"]) != expected["full_name"]
                or link.get("ref") != pr[side]["ref"]
                or link.get("sha") != (run["head_sha"] if side == "head" else pr["base"]["sha"])):
            return False
    return True


def bound(pr, run, *, current=True):
    """Authorization remains narrower than the reporting scope."""
    return (isinstance(run.get("path"), str) and run["path"] in PR_CHECKS
            and _linked(pr, run, current=current))


def newer(check, old):
    # A branch can return to an earlier SHA. Require agreement of both
    # identifiers and the creation clock, never the last update of a rerun.
    try:
        return (check["id"] > old["id"] and check["run_number"] > old["run_number"]
                and timestamp(check["created_at"]) > timestamp(old["created_at"]))
    except (KeyError, TypeError, ValueError, AttributeError):
        return False


def current_checks(pr, runs):
    """Return only checks for this PR. Ambiguous evidence cannot authorize a write."""
    if not local_pr(pr):
        return {}
    latest, uncertain, paths = {}, set(), {}
    for run in runs:
        if run.get("event") not in (None, "pull_request"):
            continue
        key = run.get("workflow_id")
        if not bound(pr, run):
            # A row without an id cannot be quarantined under the key None:
            # it may be the latest result for the very check being considered.
            if run.get("head_branch") in (None, "", pr["head"]["ref"]):
                if not positive(key) or run.get("path") in PR_CHECKS:
                    return {}
                uncertain.add(key)
            continue
        if paths.setdefault(run["path"], key) != key:
            return {}  # Two workflow ids for one path cannot prove replacement.
        previous = latest.get(key)
        if previous is None or newer(run, previous):
            latest[key] = run
        elif not newer(previous, run):
            uncertain.add(key)
    return {k: r for k, r in latest.items() if k not in uncertain}


def observed_workflows(pr, runs):
    """Display the whole PR without admitting extra checks into reconciliation."""
    if not local_pr(pr):
        return {}, True
    latest, paths, ids = {}, {}, {}
    uncertain = set()
    incomplete = False
    for run in runs:
        if run.get("head_branch") not in (None, "", pr["head"]["ref"]):
            continue
        path, wid = run.get("path"), run.get("workflow_id")
        if (not isinstance(path, str) or not re.fullmatch(r"\.github/workflows/[a-zA-Z0-9_.-]+\.ya?ml", path)
                or not _linked(pr, run)):
            incomplete = True
            continue
        if paths.setdefault(path, wid) != wid or ids.setdefault(wid, path) != path:
            uncertain.update([wid, paths[path]])
            continue
        prev = latest.get(wid)
        if prev is None or newer(run, prev):
            latest[wid] = run
        elif not newer(prev, run):
            uncertain.add(wid)
    return {k: v for k, v in latest.items() if k not in uncertain}, incomplete or bool(uncertain)


def workflow_summary(pr, runs, writable):
    checks, incomplete = observed_workflows(pr, runs)
    counts = {"success": 0, "active": 0, "failed": 0, "other": 0}
    details = []
    for _, item in sorted(checks.items()):
        state, result = item.get("status"), item.get("conclusion")
        if state in ACTIVE and result is None:
            label = "active"
        elif state == "completed" and result == "success":
            label = "success"
        elif state == "completed" and result in {"failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale"}:
            label = "failed"
        else:
            label = "other"
        counts[label] += 1
        if label != "success":
            run_id = item["id"]
            url = f"https://github.com/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{run_id}"
            name = item["path"].rsplit("/", 1)[1]
            reason = state if label == "active" else result
            if reason not in ACTIVE | {"failure", "cancelled", "timed_out", "action_required",
                                       "startup_failure", "stale", "neutral", "skipped"}:
                reason = "unknown"
            details.append(f"- #{pr['number']} [{name} / {run_id}]({url}) · {reason}")
    state = "draft" if pr["draft"] else "ready"
    note = "partial" if incomplete else ("no runs" if not checks else "bound")
    row = (f"| #{pr['number']} | {state} | {len(checks)} | {counts['success']} | {counts['active']} | "
           f"{counts['failed']} | {counts['other']} | {len(writable)} | {note} |")
    # Rollups are advisory. A missing/failed/skipped workflow never authorizes
    # retries, and cannot free a slot for optional work on a ready PR.
    pending = incomplete or not checks or counts["success"] != len(checks)
    return row, details, pending


def active_runs(repo):
    # Observe queued before in_progress to catch jobs starting mid-scan.
    for status in sorted(ACTIVE, key=lambda name: (name == "in_progress", name)):
        yield from pages(repo + "/actions/runs?status=" + status, "workflow_runs", verify_count=True)


def competing(pr, check, runs):
    # A -> B -> A: the head-only list cannot see B. An ambiguous active
    # record on this branch must not authorize another attempt either.
    for run in runs:
        if run.get("event") not in (None, "pull_request"):
            continue
        if run.get("head_branch") not in (None, "", pr["head"]["ref"]):
            continue
        if (not positive(run.get("workflow_id")) or run["workflow_id"] == check["workflow_id"]
                or run.get("path") == check["path"]):
            return True
    return False


def retry_candidates(prs, runs_by_pr, now, activity=()):
    result = []
    for pr in prs:
        runs = runs_by_pr[pr["number"]]
        latest = current_checks(pr, runs)
        if not latest:
            continue
        active = {r.get("workflow_id") for r in runs if r.get("status") in ACTIVE
                  and r.get("head_branch") == pr["head"]["ref"]}
        labels = {i["name"] for i in pr.get("labels", [])}
        for key, run in latest.items():
            if (key in active or run.get("status") != "completed" or run["run_attempt"] != 1
                    or competing(pr, run, activity)):
                continue
            # Never retry deterministic failures or manual cancellation by default.
            if run.get("conclusion") != "timed_out" and not (
                run.get("conclusion") == "cancelled" and "ci:retry-interrupted" in labels
            ):
                continue
            try:
                updated = timestamp(run["updated_at"])
                if now - updated < MIN_AGE:
                    continue
            except (KeyError, TypeError, ValueError, AttributeError):
                continue
            if pr["draft"] and "ci:retry-interrupted" not in labels:
                continue
            priority = 0 if "ci:priority" in labels else 1 if not pr["draft"] else 2
            result.append((priority, updated, pr["number"], run["id"]))
    return sorted(result)


def superseded_runs(prs, runs_by_pr, active):
    """Only queued PR runs with a demonstrably newer current replacement."""
    result = []
    for pr in prs:
        current = current_checks(pr, runs_by_pr[pr["number"]])
        for old in active.values():
            check = current.get(old.get("workflow_id"))
            if (check and old.get("status") == "queued" and "conclusion" in old and old["conclusion"] is None
                    and old.get("run_attempt") == 1 and bound(pr, old, current=False)
                    and check["path"] == old["path"] and newer(check, old)
                    and ((check.get("status") in ACTIVE and "conclusion" in check and check["conclusion"] is None)
                         or (check.get("status") == "completed" and check.get("conclusion") == "success"))):
                result.append((pr["number"], old["id"], old["workflow_id"]))
    return sorted(set(result))


def linux_regression_only(repo, run_id):
    """A retry reuses the *old* workflow. Only retry a proven Linux job set."""
    data = api(repo + f"/actions/runs/{run_id}/jobs?filter=latest&per_page=100")
    if not isinstance(data, dict) or not positive(data.get("total_count")):
        return False
    jobs = data.get("jobs")
    if not isinstance(jobs, list) or len(jobs) != data["total_count"]:
        return False
    seen = set()
    for job in jobs:
        if (not isinstance(job, dict) or not positive(job.get("id")) or job["id"] in seen
                or job.get("run_id") != run_id or job.get("run_attempt") != 1
                or job.get("status") != "completed" or job.get("labels") not in
                (["ubuntu-latest"], ["ubuntu-24.04"], ["ubuntu-22.04"])):
            return False
        seen.add(job["id"])
    return True


def unassigned(repo, run_id):
    # A queued workflow may already have assigned or completed matrix jobs.
    # A partial, empty or changing list is never evidence that nothing started.
    data = api(repo + f"/actions/runs/{run_id}/jobs?filter=latest&per_page=100")
    jobs = data.get("jobs") or []
    return (bool(jobs) and positive(data.get("total_count")) and data["total_count"] == len(jobs)
            and len({j.get("id") for j in jobs}) == len(jobs)
            and all(positive(j.get("id")) and positive(j.get("run_id")) and j["run_id"] == run_id
                    and j.get("status") == "queued" and positive(j.get("run_attempt")) and j["run_attempt"] == 1
                    and "conclusion" in j and j["conclusion"] is None
                    and "runner_id" in j and j["runner_id"] in (None, 0)
                    and "runner_name" in j and j["runner_name"] in (None, "")
                    and "started_at" in j and j["started_at"] is None
                    and "completed_at" in j and j["completed_at"] is None and j.get("steps") == [] for j in jobs))


def head_runs(repo, pr):
    path = repo + "/actions/runs?event=pull_request&head_sha=" + pr["head"]["sha"]
    return list(pages(path, "workflow_runs", verify_count=True))


def same_run(a, b):
    return all(a.get(k) == b.get(k) for k in (
        "id", "workflow_id", "path", "head_sha", "head_branch", "event", "run_number",
        "run_attempt", "created_at", "updated_at", "status", "conclusion"))


def recheck(repo, original, target, now, *, cancel=False):
    if not local_pr(original) or not bound(original, target, current=not cancel):
        return False
    n, run_id = original["number"], target["id"]
    if cancel:
        if not unassigned(repo, run_id):
            return False
    else:
        busy = [r for r in active_runs(repo) if str(r["id"]) != os.environ.get("GITHUB_RUN_ID")]
        if len({r["id"] for r in busy}) >= MAX_ACTIVE or competing(original, target, busy):
            return False
    runs = head_runs(repo, original)
    # Jobs and list reads can race with assignment, closing or relabelling.
    # Finish with the two live records, not the ones preceding those reads.
    # Read the target last for cancellation, label authority last for retry.
    # These GETs and the subsequent action are not an atomic operation.
    detail_path = repo + f"/actions/runs/{run_id}"
    if not cancel:
        detail = api(detail_path)
    pr = api(repo + f"/pulls/{n}")
    if (not local_pr(pr) or pr.get("mergeable") is not True or pr["number"] != n
            or pr["base"]["repo"]["id"] != original["base"]["repo"]["id"]
            or any(pr[side][k] != original[side][k] for side in ("head", "base") for k in ("ref", "sha"))):
        return False
    if cancel:
        detail = api(detail_path)
    if not same_run(detail, target) or not bound(pr, detail, current=not cancel):
        return False
    if cancel:
        return bool(superseded_runs([pr], {n: runs}, {run_id: detail}))
    # Reapply all eligibility checks, including the live label and any
    # successful, running or newer attempt that appeared after discovery.
    return (any(same_run(r, detail) for r in runs)
            and any(item[-1] == run_id for item in retry_candidates([pr], {n: runs}, now)))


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


def pages(path, key=None, max_pages=10, *, verify_count=False):
    expected = None
    for page in range(1, max_pages + 1):
        sep = "&" if "?" in path else "?"
        data = api(f"{path}{sep}per_page=100&page={page}")
        rows = data[key] if key else data
        if verify_count:
            if page == 1:
                expected = data.get("total_count")
            if (type(expected) is not int or expected != data.get("total_count")
                    or (len(rows) < 100 and expected != (page - 1) * 100 + len(rows))):
                raise RuntimeError("Incomplete or changing workflow list; refusing to act")
        yield from rows
        if len(rows) < 100:
            return
    raise RuntimeError("Pagination cap reached; scheduler will not dispatch on incomplete data")


def env_int(name, default, ceiling):
    return max(0, min(ceiling, int(os.environ.get(name) or default)))


def quality_if_idle(repo, sha, now, active_count, pending_ready):
    # Avoid reading optional workflow history unless a dispatch is possible.
    # Keep the rolling limit and per-revision deduplication in front of writes.
    budget = env_int("CI_QUALITY_DAILY_LIMIT", 0, 4)
    if not budget or active_count or pending_ready:
        return None
    path = repo + "/actions/workflows/continuous-quality.yml/runs"
    since = (now - dt.timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    for _ in pages(path + "?created=" + urllib.parse.quote(">=" + since), "workflow_runs",
                   verify_count=True):
        budget -= 1
        if budget <= 0:
            return None
    history = pages(path + "?head_sha=" + sha, "workflow_runs", verify_count=True)
    return select_quality(history, sha, active_count, pending_ready, budget)


def main():
    repo = "/repos/" + os.environ["GITHUB_REPOSITORY"]
    default = api(repo)["default_branch"]
    if os.environ["GITHUB_REF"] != "refs/heads/" + default:
        raise RuntimeError("Mutations are restricted to the default branch")
    apply = os.environ.get("CI_APPLY") == "true"
    ref_url = repo + "/git/ref/heads/" + urllib.parse.quote(default, safe="")

    def current_controller():
        sha = api(ref_url)["object"]["sha"]
        if apply and (not re.fullmatch(r"[a-f0-9]{40}", sha) or sha != os.environ.get("GITHUB_SHA")):
            raise RuntimeError("Stale controller: the default branch has advanced; no further actions allowed.")
        return sha

    sha = current_controller()
    now = dt.datetime.now(dt.timezone.utc)
    active = {run["id"]: run for run in active_runs(repo)
              if str(run["id"]) != os.environ["GITHUB_RUN_ID"]}
    owners = {pr["number"]: pr for pr in pages(repo + "/pulls?state=open")}
    prs = list(owners.values())
    runs_by_pr = {}
    by_sha = {}
    pending_ready = False
    details = []
    lines = ["## CI queue report", f"Open PRs: {len(prs)}; active workflow runs: {len(active)}",
             "", "Counts are workflows, not matrix jobs. Only the original regression scope may be retried.",
             "", "| PR | State | Workflows | Passed | Active | Failed/cancelled | Skipped/other | Recovery scope | Evidence |",
             "|---|---|---:|---:|---:|---:|---:|---:|---|"]
    for pr in prs:
        n = pr["number"]
        head = pr["head"]["sha"]
        if head not in by_sha:
            by_sha[head] = head_runs(repo, pr)
        runs_by_pr[n] = by_sha[head]
        latest = current_checks(pr, runs_by_pr[n])
        row, problems, pending = workflow_summary(pr, runs_by_pr[n], latest)
        lines.append(row)
        details.extend(problems)
        if not pr["draft"] and (not latest or pending):
            pending_ready = True
    if details:
        lines.extend(["", "### Pending or non-successful PR workflows", *details[:80]])
        if len(details) > 80:
            lines.append(f"{len(details)-80} more rows omitted from the links; all counted in the table.")
    lines += ["", "No runs may mean a path filter, conflict, approval requirement or missing trigger; not treated as passing.",
              "Current-head queued runs are not duplicated or cancelled. Required checks are never replaced."]
    limit = min(MAX_RETRIES, env_int("CI_RETRY_LIMIT", 1, MAX_RETRIES), max(0, MAX_ACTIVE - len(active)))
    candidates = retry_candidates(prs, runs_by_pr, now, active.values())
    lines.append(f"Eligible interrupted runs: {len(candidates)}; retry slots: {limit}")
    stale = superseded_runs(prs, runs_by_pr, active)
    lines.append(f"Superseded queued runs: {len(stale)} (only same workflow with current-head evidence)")
    for n, run_id, _ in stale[:3]:
        if not recheck(repo, owners[n], active[run_id], now, cancel=True):
            continue
        lines.append(f"{'Cancel' if apply else 'Would cancel'} superseded run {run_id} for #{n}")
        if apply:
            current_controller()
            api(repo + f"/actions/runs/{run_id}/cancel", "POST", {})
    # Race check: ensure the PR is still open and the same head is current immediately before retry.
    retried = 0
    for _, _, n, run_id in candidates[:limit]:
        target = next(r for r in runs_by_pr[n] if r["id"] == run_id)
        if not linux_regression_only(repo, run_id):
            lines.append(f"Hold #{n} run {run_id}: historical job labels are not verified Linux-only")
            continue
        if not recheck(repo, owners[n], target, now):
            continue
        lines.append(f"{'Retry' if apply else 'Would retry'} #{n}: [run {run_id}](https://github.com/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{run_id})")
        if apply:
            current_controller()
            api(repo + f"/actions/runs/{run_id}/rerun-failed-jobs", "POST", {})
            retried += 1
    # Optional stress is hosted-only and uses standard runners; no new paid capacity.
    # The cap counts dispatches in the rolling 24-hour interval, not dollars.
    task = quality_if_idle(repo, sha, now, len(active) + retried + bool(candidates), pending_ready)
    if task:
        p, scenario = task
        lines.append(f"{'Dispatch' if apply else 'Would dispatch'} quality: {p} / {scenario}")
        if apply:
            current_controller()
            api(repo + "/actions/workflows/continuous-quality.yml/dispatches", "POST",
                {"ref": default, "inputs": {"platform": p, "scenario": scenario, "revision": sha}})
    else:
        lines.append("No background dispatch: budget, backlog or unique revision coverage gate.")
    text = "\n".join(lines) + "\n"
    print(text)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
        f.write(text)


def self_test():
    from unittest.mock import patch
    with patch.dict(os.environ, {"GITHUB_REPOSITORY": "x/y"}):
        _test_policy()


def _test_policy():
    sha = "a" * 40
    now = dt.datetime(2026, 1, 2, tzinfo=dt.timezone.utc)
    repo = {"full_name": "x/y", "id": 77}
    pr = {"number": 1, "state": "open", "draft": False, "mergeable": True,
          "head": {"sha": sha, "repo": repo, "ref": "branch"},
          "base": {"repo": repo, "ref": "main", "sha": "b" * 40}}
    r = dict(id=4, workflow_id=3, head_sha=sha, event="pull_request", status="completed",
             conclusion="timed_out", run_attempt=1, updated_at="2026-01-01T00:00:00Z",
             path=".github/workflows/regression.yml", run_number=4, head_branch="branch",
             created_at="2026-01-01T00:00:00Z", repository=repo, head_repository=repo, pull_requests=[pr])
    assert len(retry_candidates([pr], {1: [r]}, now)) == 1
    for change in (dict(conclusion="failure"), dict(conclusion="cancelled"),
                   dict(run_attempt=2), dict(head_sha="old"), dict(status="queued")):
        assert not retry_candidates([pr], {1: [dict(r, **change)]}, now)
    later = dict(r, id=5, run_number=5, created_at="2026-01-01T00:01:00Z", status="queued", conclusion=None)
    assert not retry_candidates([pr], {1: [r, later]}, now)
    assert not retry_candidates([dict(pr, draft=True)], {1: [r]}, now)
    labelled = dict(pr, labels=[{"name": "ci:retry-interrupted"}])
    assert len(retry_candidates([labelled], {1: [dict(r, conclusion="cancelled")]}, now)) == 1
    for change in (dict(pull_requests=[]), dict(pull_requests=[pr, labelled]),
                   dict(path=".github/workflows/release.yml"), dict(head_repository={"id": 78})):
        assert not retry_candidates([pr], {1: [dict(r, **change)]}, now)
    old = dict(r, id=3, head_sha="old", status="queued", conclusion=None, run_number=3,
               created_at="2025-12-31T23:00:00Z", pull_requests=[dict(pr, head=dict(pr["head"], sha="old"))])
    assert superseded_runs([pr], {1: [dict(r, status="queued", conclusion=None)]}, {3: old}) == [(1, 3, 3)]
    assert not superseded_runs([pr], {1: [r]}, {3: old})
    success = dict(r, conclusion="success")
    assert superseded_runs([pr], {1: [success]}, {3: old}) == [(1, 3, 3)]
    assert not superseded_runs([pr], {1: [success]}, {3: dict(old, run_number=6)})
    assert not superseded_runs([pr], {1: [success]}, {3: dict(old, pull_requests=[])})
    assert not superseded_runs([pr], {1: [dict(r, status="queued", conclusion=None)]}, {3: dict(old, status="in_progress")})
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
