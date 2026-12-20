"""Plan locally, reserve once, dispatch source checks, collect an exact GitHub run on completion."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import sqlite3
import subprocess
import time
from contextlib import closing
from pathlib import Path
from zipfile import ZipFile

from script.delivery import catalog, checks, handoff, results

DB = """
CREATE TABLE IF NOT EXISTS qa_runs(
 id INTEGER PRIMARY KEY, scope TEXT NOT NULL, req TEXT NOT NULL, created INTEGER NOT NULL,
 status TEXT NOT NULL, run INTEGER UNIQUE, attempt INTEGER, observed INTEGER, fingerprint TEXT,
 report TEXT, report_digest TEXT, dispatched INTEGER DEFAULT 0, runner_seconds INTEGER);
CREATE INDEX IF NOT EXISTS by_scope ON qa_runs(scope, id);
CREATE TABLE IF NOT EXISTS qa_decisions(
 id INTEGER PRIMARY KEY, request INTEGER, ts INTEGER, decision TEXT, note TEXT);
"""
HOST = "github.com"
REPO = catalog.REPO
VIEW = "databaseId,headSha,headBranch,url,status,conclusion,attempt,workflowName,event,jobs,createdAt,updatedAt"
READY = {"failed", "cancelled", "blocked"}


def database(folder: Path) -> sqlite3.Connection:
    db = handoff.open_store(folder)
    db.executescript(DB)
    return db


def scope(request: dict) -> str:
    # Share identical jobs across branch aliases of the same commit.
    return catalog.digest({k: v for k, v in request.items() if k != "ref"})


def gh(*args: str) -> bytes:
    env = {**os.environ, "GH_HOST": HOST, "GH_PROMPT_DISABLED": "1", "GH_NO_UPDATE_NOTIFIER": "1"}
    return subprocess.check_output(["gh", *args], cwd=catalog.ROOT, env=env, timeout=70)


def api(route: str) -> bytes:
    return gh("api", "--hostname", HOST, "repos/" + REPO + "/actions/" + route)


def now() -> int:
    return int(time.time())


def decision(db: sqlite3.Connection, pk: int, name: str, note: str = "") -> None:
    db.execute(
        "INSERT INTO qa_decisions(request,ts,decision,note) VALUES(?,?,?,?)", (pk, now(), name, note)
    )


def stored(row: sqlite3.Row, folder: Path) -> dict:
    path = folder / row["report"] / "results.json"
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != row["report_digest"]:
        raise ValueError("stored results were modified")
    result = json.loads(data)
    if (
        result["request"] != json.loads(row["req"])
        or result["run"] != row["run"]
        or result["attempt"] != row["attempt"]
        or row["fingerprint"] != result["environment_key"]
    ):
        raise ValueError("receipt does not match the index")
    return result


def reserve(
    db: sqlite3.Connection, folder: Path, request: dict, env_key: str = "", retry: str = ""
) -> dict:
    key = scope(request)
    if env_key and not catalog.HASH.fullmatch(env_key):
        raise ValueError("environment digest required")
    if retry and not handoff.CODE.fullmatch(retry):
        raise ValueError("use a short non-sensitive retry reason code")
    with db:
        db.execute("BEGIN IMMEDIATE")
        known = db.execute(
            "SELECT * FROM qa_runs WHERE scope=? ORDER BY id DESC LIMIT 1", (key,)
        ).fetchone()
        if known:
            status = known["status"]
            pk = known["id"]
            if status == "verified":
                result = stored(known, folder)
                if not result["verified"]:
                    raise ValueError("index inconsistency")
                if env_key == result["environment_key"]:
                    decision(db, pk, "reuse")
                    return {"decision": "reuse", "url": result["url"], "condition": result["condition_key"]}
                if not retry:
                    decision(db, pk, "available")
                    return {
                        "decision": "available",
                        "url": result["url"],
                        "environment": result["environment_key"],
                    }
                if not env_key:
                    raise ValueError("existing verified receipt, specify a different requested environment")
            elif status not in READY or not retry:
                decision(db, pk, "join" if status not in READY else "hold")
                return {
                    "decision": "join" if status not in READY else "hold",
                    "state": status,
                    "run": known["run"],
                }
        new = db.execute(
            "INSERT INTO qa_runs(scope,req,created,status) VALUES(?,?,?,'reserved')",
            (key, json.dumps(request, sort_keys=True), now()),
        )
        pk = int(new.lastrowid or 0)
        decision(db, pk, "reserved", retry)
        return {"decision": "reserved", "id": pk}


def attach(db: sqlite3.Connection, pk: int, run: int | None, sent: bool) -> None:
    with db:
        target = "submitted" if run else "unresolved"
        if (
            db.execute(
                "UPDATE qa_runs SET status=?,run=?,dispatched=? WHERE id=? AND status='reserved'",
                (target, run, int(sent), pk),
            ).rowcount
            != 1
        ):
            raise ValueError("reservation lost")
        decision(db, pk, target)


def canonical(req: dict) -> None:
    lane = req["suite"]
    wanted = catalog.task(lane, req["sha"], req["ref"], catalog.baseline(lane))
    if req != wanted or checks.git("rev-parse", "HEAD").decode().strip() != req["sha"]:
        raise ValueError("unreviewed dispatch request or checkout changed")


def launch(
    db: sqlite3.Connection, folder: Path, req: dict, existing: list, env_key: str = "", retry: str = ""
) -> dict:
    canonical(req)
    candidate = reserve(db, folder, req, env_key, retry)
    if candidate["decision"] != "reserved":
        return candidate
    pk = candidate["id"]
    # A second machine may already have sent this workflow. Do not guess its inputs.
    other = [
        r
        for r in existing
        if r["path"].split("@")[0] == ".github/workflows/" + req["workflow"]
        and r["head_sha"] == req["sha"]
        and r["event"] == "workflow_dispatch"
        and not db.execute("SELECT 1 FROM qa_runs WHERE run=?", (r["id"],)).fetchone()
    ]
    if other:
        attach(db, pk, None, False)
        return {"decision": "compare-remote-first", "id": pk, "run_ids": [r["id"] for r in other]}
    flags = []
    for key, value in req["parameters"].items():
        if value != "":
            flags += ["-f", f"{key}={value}"]
    # No implicit duplicates on transport failures or an older gh without a run URL.
    try:
        response = gh(
            "workflow", "run", req["workflow"], "--repo", REPO, "--ref", req["ref"], *flags
        ).decode()
        ids = set(re.findall(re.escape(catalog.BASE_URL) + r"(\d+)\b", response))
    except (subprocess.SubprocessError, OSError, UnicodeError):
        attach(db, pk, None, False)
        raise
    run = int(ids.pop()) if len(ids) == 1 else None
    attach(db, pk, run, True)
    return {
        "decision": "sent" if run else "check-remote",
        "id": pk,
        "run": run,
        "url": catalog.BASE_URL + str(run) if run else None,
    }


def remote_runs(sha: str, ref: str) -> list:
    if checks.git("status", "--porcelain"):
        raise ValueError("commit scoped changes before launching")
    line = (
        checks.git("ls-remote", "--refs", "https://github.com/" + REPO + ".git", "refs/heads/" + ref)
        .decode()
        .split()
    )
    if line != [sha, "refs/heads/" + ref]:
        raise ValueError("push or resolve the remote branch first")
    data = json.loads(api("runs?head_sha=" + sha + "&event=workflow_dispatch&per_page=100"))
    if data["total_count"] != len(data["workflow_runs"]):
        raise ValueError("incomplete remote index")
    return data["workflow_runs"]


def read_archive(payload: bytes, expected_digest: str, request: dict, proof: dict) -> list:
    if len(payload) > 4_000_000 or "sha256:" + hashlib.sha256(payload).hexdigest() != expected_digest:
        raise ValueError("artifact failed size or digest check")
    with ZipFile(io.BytesIO(payload)) as archive:
        if (
            sorted(archive.namelist()) != ["index.html", "junit.xml", "results.json"]
            or sum(i.file_size for i in archive.infolist()) > 8_000_000
        ):
            raise ValueError("unexpected test index members")
        raw = json.loads(archive.read("results.json"))
    if (
        raw["schema"] != "letter-results/1"
        or raw["request"] != request
        or raw["request_key"] != catalog.digest(request)
        or raw["run"] != proof["databaseId"]
        or raw["attempt"] != proof["attempt"]
        or raw["url"] != proof["url"]
    ):
        raise ValueError("wrong input, run or attempt")
    # The aggregate adds placeholders for unexecuted checks. Rebuild those
    # from the known contract instead of treating them as runner evidence.
    cases = [c for c in raw["cases"] if c["state"] != "missing"]
    recorded = {(c["job"], c["name"]) for c in cases}
    for case in raw["cases"]:
        if case["state"] != "missing":
            continue
        if (
            case["job"] not in request["jobs"]
            or case["name"] not in results.required_cases(request, case["job"])
            or case.get("seconds") is not None
            or (case["job"], case["name"]) in recorded
        ):
            raise ValueError("inconsistent unexecuted case")
        recorded.add((case["job"], case["name"]))
    if any(c["job"] not in raw["environment"] for c in cases):
        raise ValueError("test lacks job evidence")
    observations = [
        dict(
            run=raw["run"],
            attempt=raw["attempt"],
            sha=request["sha"],
            name=n,
            environment=e,
            cases=[c for c in cases if c["job"] == n],
            performance=raw["performance"] if i == 0 else [],
        )
        for i, (n, e) in enumerate(raw["environment"].items())
    ]
    return observations


def receipt(req: dict, proof: dict) -> tuple[list, str | None]:
    run = proof["databaseId"]
    name = "la-index-" + str(proof["attempt"])
    items = json.loads(api(f"runs/{run}/artifacts?name={name}&per_page=100"))
    hits = [a for a in items["artifacts"] if a["name"] == name and not a["expired"]]
    if not hits:
        return [], None
    if len(hits) != 1 or hits[0]["size_in_bytes"] > 4_000_000:
        raise ValueError("ambiguous or excessive artifacts")
    entry = hits[0]
    if entry.get("workflow_run", {}).get("id") != run or entry["workflow_run"]["head_sha"] != req["sha"]:
        raise ValueError("artifact provenance mismatch")
    digest = entry["digest"]
    data = api(f"artifacts/{int(entry['id'])}/zip")
    return read_archive(data, digest, req, proof), digest


def verify_run(req: dict, proof: dict, run: int) -> None:
    if (
        proof["databaseId"] != run
        or proof["url"] != catalog.BASE_URL + str(run)
        or proof["headSha"] != req["sha"]
        or proof["headBranch"] != req["ref"]
        or proof["event"] != "workflow_dispatch"
        or proof["path"] != ".github/workflows/" + req["workflow"]
    ):
        raise ValueError("run identity mismatch")


def load_proof(run: int) -> dict:
    info = json.loads(api(f"runs/{run}"))
    proof = dict(
        databaseId=info["id"],
        headSha=info["head_sha"],
        headBranch=info["head_branch"],
        event=info["event"],
        status=info["status"],
        conclusion=info["conclusion"],
        url=info["html_url"],
        path=info["path"].split("@")[0],
        attempt=info["run_attempt"],
        createdAt=info["created_at"],
        updatedAt=info["updated_at"],
        jobs=[],
    )
    if info["status"] == "completed":
        joblist = json.loads(api(f"runs/{run}/attempts/{proof['attempt']}/jobs?per_page=100"))
        if joblist["total_count"] != len(joblist["jobs"]):
            raise ValueError("partial job results")
        proof["jobs"] = [
            dict(
                name=j["name"],
                databaseId=j["id"],
                status=j["status"],
                conclusion=j["conclusion"],
                startedAt=j["started_at"],
                completedAt=j["completed_at"],
                steps=j["steps"],
            )
            for j in joblist["jobs"]
        ]
    return proof


def finalize(req: dict, proof: dict, observations: list, digest: str | None) -> dict:
    result = results.analyze(req, proof, observations)
    index = [j["state"] for j in result["jobs"] if j["name"] == "test-index"]
    if index != ["success"] or not digest:
        result["verified"] = False
        if not any(p["name"] == "test-index" for p in result["problems"]):
            result["problems"].append(
                dict(
                    name="test-index",
                    state=index[0] if len(index) == 1 and digest is not None else "missing",
                    steps=[],
                    url=result["url"],
                    related=["QA"],
                )
            )
    result["artifact_digest"] = digest
    return result


def collect(
    db: sqlite3.Connection, folder: Path, run: int, link: int | None = None, attempt: int | None = None
) -> dict:
    if run < 1:
        raise ValueError("numeric workflow run required")
    row = (
        db.execute("SELECT * FROM qa_runs WHERE run=?", (run,))
        if link is None
        else db.execute("SELECT * FROM qa_runs WHERE id=?", (link,))
    ).fetchone()
    if not row or (link is not None and row["status"] not in {"reserved", "unresolved"}):
        raise ValueError("no matching local reservation")
    if row["report"] and (attempt is None or attempt == row["attempt"]):
        return results.brief(stored(row, folder))
    req = json.loads(row["req"])
    proof = load_proof(run)
    verify_run(req, proof, run)
    if attempt and (attempt != proof["attempt"] or (row["attempt"] or 0) > attempt):
        raise ValueError("stale or unknown run attempt")
    if proof["status"] != "completed":
        return {"state": proof["status"], "url": proof["url"], "verified": False}
    obs, digest = receipt(req, proof)
    if link is not None and not digest:
        raise ValueError("cannot link without matching dispatch inputs")
    result = finalize(req, proof, obs, digest)
    location = f"reports/{run}/{proof['attempt']}"
    destination = folder / location
    if destination.resolve() != folder.resolve() / location:
        raise ValueError("linked output path")
    state = (
        "verified"
        if result["verified"]
        else "failed"
        if result["state"] in results.FAIL
        else "cancelled"
        if result["state"] == "cancelled"
        else "blocked"
    )
    with db:
        db.execute("BEGIN IMMEDIATE")
        current = db.execute("SELECT run,attempt FROM qa_runs WHERE id=?", (row["id"],)).fetchone()
        if current["run"] not in (None, run) or (current["attempt"] or 0) >= proof["attempt"]:
            raise ValueError("another collector already accepted the same or newer attempt")
        results.save(destination, result)
        # No annotations or log output saved. Keep a compact compatible receipt for independent review.
        compact = {**proof, "jobs": [{k: v for k, v in j.items() if k != "steps"} for j in proof["jobs"]]}
        compact["indexVerified"] = result["verified"]
        compact["artifactSHA256"] = digest
        p = destination / "proof.json"
        if p.is_symlink():
            raise ValueError("linked proof path")
        p.write_text(json.dumps(compact, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        db.execute(
            """UPDATE qa_runs SET run=?,attempt=?,status=?,fingerprint=?,observed=?,report=?,
            report_digest=?,runner_seconds=? WHERE id=?""",
            (
                run,
                proof["attempt"],
                state,
                result["environment_key"],
                now(),
                location,
                hashlib.sha256((destination / "results.json").read_bytes()).hexdigest(),
                result["runner_seconds"],
                row["id"],
            ),
        )
        decision(db, row["id"], state)
    return {**results.brief(result), "report": location}


def stats(db: sqlite3.Connection) -> dict:
    decisions = {
        r[0]: r[1] for r in db.execute("SELECT decision,count(*) FROM qa_decisions GROUP BY decision")
    }
    rows = db.execute("SELECT status,dispatched,runner_seconds FROM qa_runs").fetchall()
    state = {r[0]: r[1] for r in db.execute("SELECT status,count(*) FROM qa_runs GROUP BY status")}
    complete = sum(state.get(s, 0) for s in ("verified", "failed"))
    dispatched = sum(r["dispatched"] for r in rows)
    reuse = decisions.get("reuse", 0)
    seconds = [r["runner_seconds"] for r in rows if r["runner_seconds"] is not None]
    return dict(
        requests=len(rows),
        dispatched=dispatched,
        states=state,
        events=decisions,
        confirmed_reuses=reuse,
        runner_seconds=sum(seconds) if seconds else None,
        success_rate=round(state.get("verified", 0) / complete, 4) if complete else None,
        reuse_rate=round(reuse / (dispatched + reuse), 4) if dispatched + reuse else None,
    )


def run(opts: argparse.Namespace) -> dict:
    folder = opts.store
    if opts.cmd in ("collect", "status"):
        with closing(database(folder)) as db:
            if opts.cmd == "status":
                return {
                    "metrics": stats(db),
                    "jobs": [
                        dict(
                            id=r["id"],
                            suite=json.loads(r["req"])["suite"],
                            sha=json.loads(r["req"])["sha"],
                            status=r["status"],
                            run=r["run"],
                            report=r["report"],
                        )
                        for r in db.execute("SELECT * FROM qa_runs ORDER BY id DESC LIMIT 50")
                    ],
                }
            return collect(db, folder, opts.run, opts.link, opts.attempt)
    files = checks.changes(opts.base)
    plan = catalog.route(files, opts.stage)
    if opts.cmd == "plan":
        return {**plan, "files": files}
    if opts.stage == "release":
        raise ValueError("release is review only")
    lanes = catalog.compact(set(opts.lane or plan["selected"]))
    if not lanes:
        return plan
    if not set(lanes) <= set(plan["selected"] + plan["at_integration"]):
        raise ValueError("not in impact set")
    if opts.environment and len(lanes) != 1:
        raise ValueError("one suite per environment key")
    checks.verify(files)
    sha = checks.git("rev-parse", "HEAD").decode().strip()
    ref = checks.git("branch", "--show-current").decode().strip()
    requests = [catalog.task(lane, sha, ref, catalog.baseline(lane)) for lane in lanes]
    remote = remote_runs(sha, ref)
    with closing(database(folder)) as db:
        sent = {
            req["suite"]: launch(db, folder, req, remote, opts.environment, opts.retry) for req in requests
        }
        return {
            "sha": sha,
            "branch": ref,
            "jobs": sent,
            "remaining": sorted(set(plan["selected"]) - set(lanes)),
        }


def cli() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--store",
        type=Path,
        default=Path(os.environ.get("LA_DELIVERY_DIR", Path.home() / ".local/state/letter-assistant")),
    )
    subs = parser.add_subparsers(dest="cmd", required=True)
    for cmd in ("plan", "launch"):
        sub = subs.add_parser(cmd)
        sub.add_argument("--base", default="origin/main")
        sub.add_argument("--stage", choices=catalog.STAGES, default="change")
        if cmd == "launch":
            sub.add_argument("--lane", choices=catalog.SUITES, action="append")
            sub.add_argument("--environment", default="")
            sub.add_argument("--retry", default="")
    subs.add_parser("status")
    sub = subs.add_parser("collect")
    sub.add_argument("run", type=int)
    sub.add_argument("--attempt", type=int)
    sub.add_argument("--link", type=int)
    result = run(parser.parse_args())
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if result.get("verified") is False:
        raise SystemExit(1)


if __name__ == "__main__":
    cli()
