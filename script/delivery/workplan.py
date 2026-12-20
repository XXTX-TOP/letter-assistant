"""Local dependency plan over the handoff inbox. No network calls or automatic execution."""

import argparse
import json
import os
import re
import sqlite3
import time
from collections import Counter
from contextlib import closing
from graphlib import TopologicalSorter
from pathlib import Path
from typing import Any, Optional

from script.delivery import handoff

POOL = Path(__file__).with_name("pool.json")
PAUSED = {"dev09", "ops"}
NEXT = {
    "BACKLOG": {"READY"},
    "READY": {"RUNNING"},
    "RUNNING": {"TESTING", "BLOCKED", "FAILED"},
    "BLOCKED": {"RUNNING"},
    "TESTING": {"REVIEW", "BLOCKED", "FAILED"},
    "REVIEW": {"INTEGRATION", "FAILED"},
    "INTEGRATION": {"DONE", "FAILED"},
    "DONE": set(),
    "FAILED": {"RUNNING"},
}
ACTIVE = {"RUNNING", "TESTING", "REVIEW", "INTEGRATION"}
FIELDS = {
    "task",
    "goal",
    "stage",
    "owner",
    "priority",
    "module",
    "files",
    "deps",
    "acceptance",
    "tests",
    "jobs",
    "next_step",
}
REVIEW = {"REVIEW", "INTEGRATION", "DONE"}
SCHEMA = (
    """CREATE TABLE IF NOT EXISTS work_items(
         task TEXT PRIMARY KEY, spec TEXT NOT NULL, enabled INTEGER DEFAULT 0)""",
    """CREATE TABLE IF NOT EXISTS work_log(
         task TEXT, rev INTEGER, ts INTEGER, status TEXT, actor TEXT,
         sha TEXT, run INTEGER, reason TEXT, PRIMARY KEY(task,rev))""",
)


def _paths(files: list[str]) -> tuple[str, ...]:
    return tuple(path.lower() + "/" for path in files)


def overlap(a: list[str], b: list[str]) -> bool:
    return any(x.startswith(y) or y.startswith(x) for x in _paths(a) for y in _paths(b))


def validate(pool: list[dict]) -> list[str]:
    """Require an immutable, closed DAG. File scopes are literal repo paths or subtrees."""
    if not isinstance(pool, list) or not pool:
        raise ValueError("expected a non-empty pool")
    graph: dict[str, list[str]] = {}
    stages = {}
    for item in pool:
        if not isinstance(item, dict) or item.keys() != FIELDS:
            raise ValueError("unexpected work item fields")
        for key in ("goal", "module", "acceptance", "next_step", "task"):
            if not isinstance(item[key], str) or not item[key].strip():
                raise ValueError("missing work item field")
        name = item["task"]
        if (
            not handoff.CODE.fullmatch(name)
            or name in graph
            or item["owner"] not in handoff.ROLES
            or type(item["stage"]) is not int
            or item["stage"] not in (1, 2)
            or item["priority"] not in ("P0", "P1", "P2")
        ):
            raise ValueError("invalid identity, stage or priority")
        for key in ("deps", "files", "tests", "jobs"):
            values = item[key]
            if (
                not isinstance(values, list)
                or (key != "deps" and not values)
                or not all(isinstance(v, str) and v.strip() for v in values)
                or len(set(values)) != len(values)
            ):
                raise ValueError("invalid or duplicate entries: " + key)
        if len(item["jobs"]) > 32 or any(
            not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._ (),/-]{0,119}", j) for j in item["jobs"]
        ):
            raise ValueError("invalid job name")
        if any(
            not re.fullmatch(r"[A-Za-z0-9_.-]+", segment)
            or segment.lower() in (".", "..", ".git")
            or segment.endswith(".")
            for path in item["files"]
            for segment in path.split("/")
        ):
            raise ValueError("unsafe path scope")
        graph[name] = item["deps"]
        stages[name] = item["stage"]
    if any(dep not in graph or stages[dep] > stages[name] for name in graph for dep in graph[name]):
        raise ValueError("unknown or later-stage dependency")
    return list(TopologicalSorter(graph).static_order())


def _initialized(db: sqlite3.Connection) -> bool:
    return (
        db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='work_items'").fetchone()
        is not None
    )


def _pool() -> list[dict]:
    items = json.loads(POOL.read_text(encoding="utf-8"))
    validate(items)
    return items


def seed(db: sqlite3.Connection, actor: str, pool: Optional[list[dict]] = None) -> int:
    """Register immutable plans without sending packets or claiming activity."""
    if actor != "coord":
        raise ValueError("coordinator required")
    items = _pool() if pool is None else pool
    validate(items)
    with db:
        db.execute("BEGIN IMMEDIATE")
        for sql in SCHEMA:
            db.execute(sql)
        known = {row["task"]: json.loads(row["spec"]) for row in db.execute("SELECT * FROM work_items")}
        added = 0
        for item in items:
            name = item["task"]
            if name in known:
                if known[name] != item:
                    raise ValueError("immutable task changed: " + name)
                continue
            if db.execute("SELECT 1 FROM events WHERE task=?", (name,)).fetchone():
                raise ValueError("existing handoff: " + name)
            db.execute(
                "INSERT INTO work_items(task,spec) VALUES(?,?)",
                (name, json.dumps(item, ensure_ascii=False)),
            )
            added += 1
    return added


def _state(db: sqlite3.Connection) -> dict[str, dict]:
    records = {}
    for row in db.execute("SELECT spec,enabled FROM work_items ORDER BY task") if _initialized(db) else []:
        item = json.loads(row["spec"])
        records[item["task"]] = dict(item, enabled=bool(row["enabled"]), events=[])
    if records:
        for row in db.execute("SELECT * FROM work_log ORDER BY task,rev"):
            records[row["task"]]["events"].append(dict(row))
    else:
        records = {item["task"]: dict(item, enabled=False, events=[]) for item in _pool()}
    for item in records.values():
        item.update(status="BACKLOG", rev=0, sha=None, run=None, reason=None, updated=None)
        if item["events"]:
            last = item["events"][-1]
            item.update({k: last[k] for k in ("status", "rev", "sha", "run", "reason")}, updated=last["ts"])
    reserved = [v for v in records.values() if v["status"] in ACTIVE]
    for item in records.values():
        item["waiting"] = [name for name in item["deps"] if records[name]["status"] != "DONE"]
        item["conflicts"] = [
            v["task"] for v in reserved if v is not item and overlap(v["files"], item["files"])
        ]
        item["eligible"] = (
            item["status"] == "READY"
            and item["enabled"]
            and item["owner"] not in PAUSED
            and not item["waiting"]
            and not item["conflicts"]
            and not any(v["owner"] == item["owner"] for v in reserved)
        )
    return records


def _order(item: dict) -> tuple:
    return (
        not item["eligible"],
        item["status"] != "READY",
        bool(item["waiting"] or item["conflicts"]),
        item["priority"],
        item["stage"],
        item["task"],
    )


def snapshot(db: sqlite3.Connection, now: int) -> dict:
    """Read a consistent snapshot without initializing or promoting the plan."""
    own = not db.in_transaction
    if own:
        db.execute("BEGIN")
    try:
        initialized = _initialized(db)
        records = _state(db)
    finally:
        if own:
            db.rollback()
    tasks = list(records.values())
    order = validate([{k: v[k] for k in FIELDS} for v in tasks])
    paths: dict[str, list[str]] = {}
    counts: Counter = Counter(dict.fromkeys(NEXT, 0))
    elapsed: Counter = Counter(dict.fromkeys(NEXT, 0))
    for name in order:
        item = records[name]
        events = item["events"]
        seconds = dict.fromkeys(NEXT, 0)
        for i, e in enumerate(events):
            end = events[i + 1]["ts"] if i + 1 < len(events) else now
            e["seconds"] = max(0, end - e["ts"]) if e["status"] != "DONE" else 0
            seconds[e["status"]] += e["seconds"]
        elapsed.update(seconds)
        counts[item["status"]] += 1
        item.update(
            seconds=seconds,
            started=events[0]["ts"] if events else None,
            rework=sum(e["status"] == "FAILED" for e in events),
            cycle_seconds=item["updated"] - events[0]["ts"] if item["status"] == "DONE" else None,
        )
        if item["status"] != "DONE" and item["owner"] not in PAUSED:
            paths[name] = max((paths.get(dep, []) for dep in item["deps"]), key=len, default=[]) + [name]
    roles = {}
    for role in handoff.ROLES:
        owned = sorted([v for v in tasks if v["owner"] == role and v["status"] != "DONE"], key=_order)
        current = next((v for v in owned if v["status"] in ACTIVE), None)
        if current is None:
            current = next((v for v in owned if v["status"] in ("BLOCKED", "FAILED")), None)
        options = [v["task"] for v in owned if v is not current]
        roles[role] = dict(
            current=current["task"] if current else None,
            next=options[0] if options else None,
            alternate=options[1] if len(options) > 1 else None,
            paused=role in PAUSED,
        )
    stats = dict(
        counts=dict(counts),
        total=len(tasks),
        done=counts["DONE"],
        blocked=counts["BLOCKED"],
        failed=counts["FAILED"],
        rework=sum(v["rework"] for v in tasks),
        seconds=dict(elapsed),
    )
    return dict(
        initialized=initialized,
        tasks=tasks,
        roles=roles,
        stats=stats,
        edges=[[d, v["task"]] for v in tasks for d in v["deps"]],
        critical_path=max(paths.values(), key=len, default=[]),
    )


def _append(
    db: sqlite3.Connection,
    item: dict,
    status: str,
    actor: str,
    now: int,
    sha: Optional[str] = None,
    run: Optional[int] = None,
    reason: Optional[str] = None,
    proof: Optional[dict] = None,
) -> None:
    before = item["status"]
    if status not in NEXT[before] or (item["updated"] is not None and now < item["updated"]):
        raise ValueError("invalid transition or timestamp")
    expected: Optional[str]
    if status == "READY":
        expected = "coord"
    elif before == "REVIEW":
        expected = handoff.recipient(item["owner"], "review")
    elif before == "INTEGRATION":
        expected = "coord"
    else:
        expected = item["owner"]
    if actor != expected or actor in PAUSED or not item["enabled"] or item["waiting"]:
        raise ValueError("wrong role or task not ready")
    if status == "RUNNING" and item["conflicts"]:
        raise ValueError("file conflict")
    if status in ("BLOCKED", "FAILED"):
        if not reason:
            raise ValueError("need a blocker code")
    elif reason is not None:
        raise ValueError("unexpected blocker")
    if before in REVIEW:
        if type(run) is not int or (sha, run) != (item["sha"], item["run"]):
            raise ValueError("review evidence mismatch")
    elif status == "REVIEW":
        if sha != item["sha"] or type(run) is not int:
            raise ValueError("test evidence mismatch")
    elif status == "TESTING":
        if not sha or run is not None:
            raise ValueError("testing requires a commit")
    elif sha is not None or run is not None:
        raise ValueError("unexpected evidence")
    # Integration records a reviewer decision without sending another review request.
    if status == "INTEGRATION":
        handoff.check_pass({"sha": sha, "run": run}, proof, tuple(item["jobs"]))
        # A completed review must not leave a claimable request or a valid old lease.
        db.execute(
            "UPDATE events SET recipient=NULL WHERE task=? AND phase='review' AND ack IS NULL",
            (item["task"],),
        )
    else:
        phase = {
            "READY": "queued",
            "RUNNING": "working",
            "TESTING": "working",
            "REVIEW": "review",
            "BLOCKED": "blocked",
            "FAILED": "rework" if before in REVIEW else "blocked",
            "DONE": "accepted",
        }[status]
        seq = db.execute(
            "SELECT COALESCE(MAX(rev),0)+1 FROM events WHERE task=?", (item["task"],)
        ).fetchone()[0]
        packet = dict(
            task=item["task"],
            owner=item["owner"],
            goal=item["task"],
            contract="plan.v1",
            check=item["task"],
            rev=seq,
            phase=phase,
            change=status,
        )
        for key, value in (("sha", sha), ("run", run), ("reason", reason)):
            if value is not None:
                packet[key] = value
        handoff.put(
            db, packet, now, proof, tuple(item["jobs"]) if status == "READY" else (), _workplan=True
        )
    db.execute(
        "INSERT INTO work_log VALUES(?,?,?,?,?,?,?,?)",
        (item["task"], item["rev"] + 1, now, status, actor, sha, run, reason),
    )


def _promote(db: sqlite3.Connection, now: int) -> list[str]:
    ready = []
    for item in _state(db).values():
        if item["enabled"] and not item["waiting"] and item["status"] == "BACKLOG":
            _append(db, item, "READY", "coord", now)
            ready.append(item["task"])
    return ready


def enable(
    db: sqlite3.Connection, actor: str, stage: int, now: int, *, tasks: tuple[str, ...] = ()
) -> list[str]:
    if actor != "coord" or type(stage) is not int or stage not in (1, 2) or not _initialized(db):
        raise ValueError("seed first and explicitly enable a stage as coordinator")
    with db:
        db.execute("BEGIN IMMEDIATE")
        eligible = {
            v["task"] for v in _state(db).values() if v["stage"] == stage and v["owner"] not in PAUSED
        }
        if not set(tasks) <= eligible:
            raise ValueError("requested task is unavailable in this stage")
        for name in tasks or eligible:
            db.execute("UPDATE work_items SET enabled=1 WHERE task=?", (name,))
        return _promote(db, now)


def advance(
    db: sqlite3.Connection,
    actor: str,
    task: str,
    status: str,
    now: int,
    *,
    rev: int,
    sha: Optional[str] = None,
    run: Optional[int] = None,
    reason: Optional[str] = None,
    proof: Optional[dict] = None,
) -> str:
    with db:
        db.execute("BEGIN IMMEDIATE")
        records = _state(db)
        if task not in records or type(rev) is not int or not 1 <= rev <= records[task]["rev"] + 1:
            raise ValueError("unknown task or revision gap")
        item = records[task]
        if rev <= item["rev"]:
            prior = item["events"][rev - 1]
            if (actor, status, sha, run, reason) != tuple(
                prior[key] for key in ("actor", "status", "sha", "run", "reason")
            ):
                raise ValueError("revision collision")
            return "duplicate"
        if status == "RUNNING" and any(
            v["owner"] == actor and v["status"] in ACTIVE for v in records.values()
        ):
            raise ValueError("role already occupied")
        _append(db, item, status, actor, now, sha, run, reason, proof)
        if status == "DONE":
            _promote(db, now)
        return "recorded"


def claim_next(db: sqlite3.Connection, actor: str, now: int) -> Optional[str]:
    """Atomically claim one eligible item. Never start a process or retry a blocked item."""
    if actor not in handoff.ROLES or actor in PAUSED:
        raise ValueError("inactive role")
    with db:
        db.execute("BEGIN IMMEDIATE")
        owned = [v for v in _state(db).values() if v["owner"] == actor]
        if any(v["status"] in ACTIVE for v in owned):
            return None
        for item in sorted(owned, key=_order):
            if item["eligible"]:
                _append(db, item, "RUNNING", actor, now)
                return str(item["task"])
    return None


def main() -> None:
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument(
        "--dir",
        type=Path,
        default=Path(os.environ.get("LA_DELIVERY_DIR", Path.home() / ".local/state/letter-assistant")),
    )
    commands = cli.add_subparsers(dest="cmd", required=True)
    commands.add_parser("status")
    for command in ("seed", "enable", "next", "advance"):
        parser = commands.add_parser(command)
        parser.add_argument("actor", choices=handoff.ROLES)
        if command == "enable":
            parser.add_argument("stage", type=int, choices=(1, 2))
            parser.add_argument("--task", action="append", default=[], help="Enable only these task IDs")
        if command == "advance":
            parser.add_argument("task")
            parser.add_argument("status", choices=tuple(NEXT))
            parser.add_argument("rev", type=int)
            parser.add_argument("--sha")
            parser.add_argument("--run", type=int)
            parser.add_argument("--reason")
            parser.add_argument("--proof", type=Path)
    args = cli.parse_args()
    try:
        with closing(handoff.open_store(args.dir)) as db:
            now = int(time.time())
            result: Any
            if args.cmd == "status":
                result = snapshot(db, now)
            elif args.cmd == "seed":
                result = seed(db, args.actor)
            elif args.cmd == "enable":
                result = enable(db, args.actor, args.stage, now, tasks=tuple(args.task))
            elif args.cmd == "next":
                result = claim_next(db, args.actor, now)
            else:
                result = advance(
                    db,
                    args.actor,
                    args.task,
                    args.status,
                    now,
                    rev=args.rev,
                    sha=args.sha,
                    run=args.run,
                    reason=args.reason,
                    proof=json.loads(args.proof.read_text(encoding="utf-8")) if args.proof else None,
                )
            print(json.dumps(result, ensure_ascii=False))
    except (KeyError, ValueError, TypeError, AttributeError, OSError, sqlite3.Error) as exc:
        cli.exit(2, f"Workplan rejected: {exc}\n")


if __name__ == "__main__":
    main()
