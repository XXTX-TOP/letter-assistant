"""Private, local, single-recipient handoffs. No scheduler, network, model or release API."""

import argparse
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import closing, nullcontext
from pathlib import Path
from typing import Any, Optional

ROLES = ("coord", "sec", "ops", "release") + tuple(f"dev{i:02d}" for i in range(1, 12))
NEXT = {
    "": {"queued"},
    "queued": {"working", "blocked"},
    "working": {"working", "blocked", "review"},
    "blocked": {"working"},
    "review": {"accepted", "rework"},
    "rework": {"working", "blocked"},
    "accepted": set(),
}
FIELDS = {"task", "owner", "rev", "phase", "goal", "contract", "check", "change", "reason", "sha", "run"}
CODE = re.compile(r"[A-Za-z][A-Za-z0-9._-]{0,63}")
SCHEMA = """
CREATE TABLE IF NOT EXISTS events(
 task TEXT, rev INTEGER, ts INTEGER, phase TEXT, packet TEXT, recipient TEXT,
 ticket TEXT, lease INTEGER, ack INTEGER, PRIMARY KEY(task,rev));
CREATE INDEX IF NOT EXISTS inbox ON events(recipient,ack,ts);
"""


def open_store(folder: Path) -> sqlite3.Connection:
    if folder.is_symlink() or folder.resolve().is_relative_to(Path(__file__).resolve().parents[2]):
        raise ValueError("use a private folder outside the checkout")
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    file = folder / "handoffs.sqlite"
    if (os.name == "posix" and folder.stat().st_mode & 0o077) or file.is_symlink():
        raise ValueError("expected a private folder, mode 0700")
    db = sqlite3.connect(file, isolation_level="IMMEDIATE", timeout=3)
    db.row_factory = sqlite3.Row
    db.executescript(SCHEMA)
    return db


def validate(p: dict) -> None:
    required = {"task", "rev", "phase", "owner", "goal", "contract", "check"}
    if (
        not isinstance(p, dict)
        or not required <= p.keys() <= FIELDS
        or p["owner"] not in ROLES
        or not p["phase"]
        or p["phase"] not in NEXT
    ):
        raise ValueError("invalid handoff")
    for key in p.keys() - {"rev", "run", "sha"}:
        if not isinstance(p[key], str) or not CODE.fullmatch(p[key]):
            raise ValueError("expected a short code")
    for key in p.keys() & {"rev", "run"}:
        if type(p[key]) is not int or not 0 < p[key] < 2**63:
            raise ValueError("invalid sequence or run")
    if "sha" in p and not re.fullmatch("[a-f0-9]{40}", p["sha"]):
        raise ValueError("expected a full commit hash")
    if p["phase"] in ("blocked", "rework") and "reason" not in p:
        raise ValueError("missing reason")
    if p["phase"] in ("review", "accepted", "rework") and not {"sha", "run"} <= p.keys():
        raise ValueError("missing evidence")


def recipient(owner: str, phase: str) -> Optional[str]:
    if phase in ("queued", "rework"):
        return owner
    if phase in ("review", "blocked"):
        if owner in ("ops", "release"):
            return "sec"
        if phase == "blocked" or owner in ("sec", "dev04"):
            return "coord" if owner != "coord" else None
        return "dev04"
    return None


def check_pass(p: dict, proof: Optional[dict], required: tuple[str, ...]) -> None:
    """Validate a local gh run view receipt, not an authorization to release."""
    if not proof or not required or not all(required):
        raise ValueError("provide a run record and the required jobs")
    url = "https://github.com/XXTX-TOP/letter-assistant/actions/runs/" + str(p["run"])
    if (
        proof.get("url") != url
        or proof.get("databaseId") != p["run"]
        or proof.get("headSha") != p["sha"]
        or proof.get("status") != "completed"
        or proof.get("conclusion") != "success"
    ):
        raise ValueError("run did not pass on this exact revision")
    for job in required:
        matches = [j for j in proof["jobs"] if j["name"] == job]
        if (
            len(matches) != 1
            or matches[0]["status"] != "completed"
            or matches[0]["conclusion"] != "success"
        ):
            raise ValueError("required job missing, skipped, ambiguous or not passed")


def put(
    db: sqlite3.Connection,
    p: dict,
    now: int,
    proof: Optional[dict] = None,
    required: tuple[str, ...] = (),
    *,
    _workplan: bool = False,
) -> str:
    validate(p)
    task, rev, phase = p["task"], p["rev"], p["phase"]
    if phase == "queued":
        if (
            not 1 <= len(required) <= 32
            or len(set(required)) != len(required)
            or not all(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._ (),/-]{0,119}", name) for name in required)
        ):
            raise ValueError("declare the exact required job names when opening a task")
    elif required:
        raise ValueError("the job list is fixed at intake")
    # A workplan transition appends its audit row and this packet in one write lock.
    if _workplan and not db.in_transaction:
        raise ValueError("missing workplan transaction")
    with nullcontext() if _workplan else db:
        if not _workplan:
            db.execute("BEGIN IMMEDIATE")
            if (
                db.execute(
                    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='work_items'"
                ).fetchone()
                and db.execute("SELECT 1 FROM work_items WHERE task=?", (task,)).fetchone()
            ):
                raise ValueError("managed task: use workplan")
        last = db.execute("SELECT * FROM events WHERE task=? ORDER BY rev DESC LIMIT 1", (task,)).fetchone()
        old = json.loads(last["packet"]) if last else {}
        before = old.get("phase", "")
        previous = old.get("rev", 0)
        jobs = sorted(required) if phase == "queued" else old.get("jobs", [])
        encoded = json.dumps({**p, "jobs": jobs}, sort_keys=True, separators=(",", ":"))
        if rev <= previous:
            same = db.execute("SELECT packet FROM events WHERE task=? AND rev=?", (task, rev)).fetchone()
            if same and same["packet"] != encoded:
                raise ValueError("sequence collision")
            return "duplicate" if same else "stale"
        if rev != previous + 1 or phase not in NEXT[before]:
            raise ValueError("out of sequence")
        if last and any(old[k] != p[k] for k in ("goal", "owner", "contract", "check")):
            raise ValueError("changed contract")
        if before == "review" and any(p[k] != old[k] for k in ("sha", "run")):
            raise ValueError("review evidence mismatch")
        if phase == "accepted":
            check_pass(p, proof, tuple(jobs))
        if phase == "review" and any(
            json.loads(row["packet"])["run"] == p["run"]
            for row in db.execute("SELECT packet FROM events WHERE task=? AND phase='rework'", (task,))
        ):
            raise ValueError("new test evidence required")
        if before == phase == "working":
            db.execute("DELETE FROM events WHERE task=? AND rev=?", (task, previous))
        # An explicit next state supersedes an outstanding lease. Keep prior decisions for audit.
        db.execute(
            "UPDATE events SET recipient=NULL WHERE task=? AND ack IS NULL AND recipient IS NOT NULL",
            (task,),
        )
        dest = recipient(p["owner"], phase)
        db.execute(
            "INSERT INTO events(task,rev,ts,phase,packet,recipient) VALUES(?,?,?,?,?,?)",
            (task, rev, now, phase, encoded, dest),
        )
    return "coalesced" if before == phase else "recorded"


def claim(db: sqlite3.Connection, role: str, now: int) -> Optional[dict]:
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute(
            "SELECT rowid, packet FROM events WHERE recipient=? AND ack IS NULL "
            "AND (lease IS NULL OR lease<=?) ORDER BY ts,rowid LIMIT 1",
            (role, now),
        ).fetchone()
        if not row:
            return None
        ticket = secrets.token_hex(16)
        db.execute("UPDATE events SET lease=?,ticket=? WHERE rowid=?", (now + 90, ticket, row["rowid"]))
        return {"packet": json.loads(row["packet"]), "ticket": ticket}


def ack(db: sqlite3.Connection, role: str, ticket: str, now: int) -> bool:
    with db:
        return (
            db.execute(
                "UPDATE events SET ack=? WHERE recipient=? AND ticket=? AND lease>? AND ack IS NULL",
                (now, role, ticket, now),
            ).rowcount
            == 1
        )


def snapshot(db: sqlite3.Connection, now: int) -> list:
    rows = db.execute("""
        SELECT e.packet,e.recipient,e.ack,e.lease,e.ts,x.started,x.rework
        FROM events e JOIN
        (SELECT task,MAX(rev) AS rev, MIN(ts) AS started,SUM(phase='rework') AS rework
         FROM events GROUP BY task) x USING(task,rev) ORDER BY task""")
    result = []
    for row in rows:
        p = json.loads(row["packet"])
        dest = row["recipient"] if row["ack"] is None else None
        result.append(
            {
                **p,
                "pending": dest,
                "leased": bool(dest and (row["lease"] or 0) > now),
                "started": row["started"],
                "updated": row["ts"],
                "rework": row["rework"],
                "cycle_seconds": row["ts"] - row["started"] if p["phase"] == "accepted" else None,
            }
        )
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dir",
        type=Path,
        default=Path(os.environ.get("LA_DELIVERY_DIR", Path.home() / ".local/state/letter-assistant")),
    )
    commands = parser.add_subparsers(dest="cmd", required=True)
    send = commands.add_parser("put")
    send.add_argument("packet", type=json.loads)
    send.add_argument("--proof", type=Path, help="Local gh run view JSON for acceptance")
    send.add_argument(
        "--need", action="append", default=[], help="At intake, repeat for every required job"
    )
    commands.add_parser("claim").add_argument("role", choices=ROLES)
    receipt = commands.add_parser("ack")
    receipt.add_argument("role", choices=ROLES)
    receipt.add_argument("ticket")
    status = commands.add_parser("status")
    status.add_argument("--watch", action="store_true")
    status.add_argument("--scope", type=Path, help="Optional local roster for indexed turn state")
    args = parser.parse_args()
    try:
        with closing(open_store(args.dir)) as db:
            result: Any
            now = int(time.time())
            if args.cmd == "put":
                proof = json.loads(args.proof.read_text()) if args.proof else None
                result = put(db, args.packet, now, proof, tuple(args.need))
            elif args.cmd == "claim":
                result = claim(db, args.role, now)
            elif args.cmd == "ack":
                result = ack(db, args.role, args.ticket, now)
            else:
                previous = None
                while True:
                    state = {"tasks": snapshot(db, int(time.time()))}
                    if args.scope:
                        from script.delivery.usage import indexed_state

                        state["windows"] = indexed_state(
                            Path.home() / ".codex", json.loads(args.scope.read_text())
                        )
                    if state != previous:
                        print(json.dumps(state), flush=True)
                        previous = state
                    if not args.watch:
                        return
                    time.sleep(30)
            print(json.dumps(result))
    except (KeyError, ValueError, AttributeError, TypeError, OSError, sqlite3.Error) as exc:
        parser.exit(2, f"Handoff rejected: {exc}\n")


if __name__ == "__main__":
    main()
