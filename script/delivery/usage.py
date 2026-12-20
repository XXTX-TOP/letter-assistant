"""Read only explicitly enrolled Codex windows. Never send logs or infer billing."""

import argparse
import json
import re
import sqlite3
from collections import Counter, defaultdict
from collections.abc import Iterator
from contextlib import closing
from datetime import datetime
from pathlib import Path
from typing import Any
from uuid import UUID

KEYS = ("input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens", "total_tokens")
MODEL = "gpt-6.3-astra"
LABEL = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}")


def instant(value: str) -> float:
    date = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if date.utcoffset() is None:
        raise ValueError("include the time zone")
    return date.timestamp()


def roster(scope: dict) -> dict[str, str]:
    threads = scope["threads"]
    if not isinstance(threads, dict) or not 1 <= len(threads) <= 64:
        raise ValueError("expected an explicit local roster")
    if len(set(threads.values())) != len(threads):
        raise ValueError("duplicate window")
    for role, uid in threads.items():
        if not LABEL.fullmatch(role) or str(UUID(uid)) != uid:
            raise ValueError("invalid role or window")
    return threads


def database(path: Path) -> sqlite3.Connection:
    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=2)
    db.execute("PRAGMA query_only=ON")
    return db


def indexed_state(home: Path, scope: dict) -> list:
    # No histories, messages or tool arguments are needed for a status refresh.
    roles = roster(scope)
    with closing(database(home / "thread_history_1.sqlite")) as history:
        rows = history.execute(
            """
        WITH ordered AS (
            SELECT thread_id,status,started_at,completed_at,error_json,
                   ROW_NUMBER() OVER(PARTITION BY thread_id ORDER BY started_at DESC,rollout_byte_offset DESC) AS rank
            FROM thread_turns WHERE thread_id IN (SELECT value FROM json_each(?))
        )
        SELECT thread_id,status,started_at,completed_at,
            CASE WHEN json_valid(error_json) THEN json_extract(error_json,'$.codexErrorInfo') END
        FROM ordered WHERE rank=1""",
            (json.dumps(roles),),
        )
        states = {
            uid: {
                "indexed_status": status,
                "started": start,
                "finished": finish,
                "usage_limited": code == "usageLimitExceeded" if code else None,
            }
            for uid, status, start, finish, code in rows
        }
    return [{"role": role, **states.get(uid, {"indexed_status": None})} for role, uid in roles.items()]


def metadata(path: Path, start: int, end: int) -> Iterator[tuple[float, str, dict]]:
    """Use indexed byte ranges. Skip the bodies of chat/tool records."""
    with path.open("rb") as stream:
        stream.seek(start)
        while stream.tell() < end:
            head = stream.readline(200)
            if not head:
                break
            relevant = b'"type":"turn_context"' in head or b'"type":"token_count"' in head
            if not head.endswith(b"\n"):
                tail = stream.readline(65536)
                if relevant:
                    head += tail
                while tail and not tail.endswith(b"\n"):
                    tail = stream.readline(65536)
            if not relevant or not head.endswith(b"\n") or stream.tell() > end:
                continue
            row = json.loads(head)
            payload = row["payload"]
            if row["type"] == "turn_context":
                yield instant(row["timestamp"]), "context", payload
            elif row["type"] == "event_msg" and payload.get("type") == "token_count":
                yield instant(row["timestamp"]), "usage", payload.get("info") or {}


def record(stats: Counter, info: dict, high: int) -> int:
    """Never add inherited cumulative counters or count a repeated snapshot twice."""
    total = (info.get("total_token_usage") or {}).get("total_tokens")
    last = info.get("last_token_usage") or {}
    if type(total) is not int or total < 0:
        stats["missing"] += 1
        return high
    if total <= high:
        stats["repeated" if high == total else "out_of_order"] += 1
        return high
    if not all(type(last.get(k)) is int and last[k] >= 0 for k in KEYS):
        stats["missing"] += 1
        return total
    size = last["total_tokens"]
    if (
        not size
        or size > total
        or (high >= 0 and total - high < size)
        or last["input_tokens"] + last["output_tokens"] != size
        or last["cached_input_tokens"] > last["input_tokens"]
        or last["reasoning_output_tokens"] > last["output_tokens"]
    ):
        stats["inconsistent"] += 1
        return total
    if high >= 0 and total - high > size:
        stats["gaps"] += 1
    stats["observations"] += 1
    stats.update({k: last[k] for k in KEYS})
    return total


def summary(counts: Counter) -> dict:
    out: dict[str, Any] = dict(counts)
    for key in KEYS:
        out[key] = counts[key] if counts["observations"] else None
    n = counts["input_tokens"]
    out["cache_share"] = round(counts["cached_input_tokens"] / n, 5) if n else None
    out["model_calls"] = out["billed_quota"] = out["duplicate_calls"] = None
    return out


def traffic(history: sqlite3.Connection, ids: list[str], begin: float, end: float) -> dict:
    query = """
        SELECT thread_id, json_extract(item_json,'$.arguments.threadId'),
               json_extract(item_json,'$.tool'), created_at_ms, json_extract(item_json,'$.status')
        FROM thread_items WHERE thread_id IN (SELECT value FROM json_each(?))
        AND item_type='mcpToolCall' AND created_at_ms>=? AND created_at_ms<?
        AND json_extract(item_json,'$.tool') IN ('read_thread','send_message_to_thread')"""
    slots: set[tuple] = set()
    counts: Counter = Counter()
    for source, target, tool, ts, status in history.execute(
        query, [json.dumps(ids), begin * 1000, end * 1000]
    ):
        if target not in ids:
            continue
        counts[tool] += 1
        if status != "completed":
            counts["not_completed"] += 1
        if tool == "read_thread":
            slots.add((source, target, ts // 30000))
    return {
        "reads": counts["read_thread"],
        "sends": counts["send_message_to_thread"],
        "not_completed": counts["not_completed"],
        "reads_in_same_pair_slot": counts["read_thread"] - len(slots),
    }


def audit(home: Path, scope: dict, begin: float, end: float, warn: int = 0) -> dict:
    if warn < 0:
        raise ValueError("threshold cannot be negative")
    if not 0 < end - begin <= 86400:
        raise ValueError("use a positive window up to 24 hours")
    roles = roster(scope)
    windows: dict[str, dict] = {}
    tasks: dict[str, Counter] = defaultdict(Counter)
    task_profiles: dict[str, set[tuple]] = defaultdict(set)
    task_tokens: dict[str, Counter] = defaultdict(Counter)
    purposes: dict[str, Counter] = defaultdict(Counter)
    profiles: set[tuple] = set()
    totals: Counter = Counter()
    sessions = (home / "sessions").resolve()
    with (
        closing(database(home / "state_5.sqlite")) as state,
        closing(database(home / "thread_history_1.sqlite")) as history,
    ):
        for role, uid in roles.items():
            ref = state.execute(
                "SELECT rollout_path,model,reasoning_effort FROM threads WHERE id=?", (uid,)
            ).fetchone()
            counts: Counter = Counter()
            if not ref or not ref[0]:
                windows[role] = {"coverage": "unavailable"}
                continue
            path = Path(ref[0]).resolve()
            if (
                not path.is_relative_to(sessions)
                or not path.name.endswith(uid + ".jsonl")
                or not path.is_file()
            ):
                windows[role] = {"coverage": "unavailable"}
                continue
            query = """SELECT turn_id,rollout_byte_offset,rollout_end_byte_offset FROM thread_turns
                WHERE thread_id=? AND started_at<? AND (completed_at IS NULL OR completed_at>=?)
                ORDER BY rollout_byte_offset"""
            high = -1
            stop = path.stat().st_size
            for turn, left, right in history.execute(query, (uid, end, int(begin))):
                if left is None or left >= stop or (right is not None and right > stop):
                    counts["unindexed"] += 1
                    continue
                tag = scope.get("turns", {}).get(turn, {})
                task, purpose = tag.get("task", "unassigned"), tag.get("purpose", "unknown")
                if not LABEL.fullmatch(task) or purpose not in {
                    "development",
                    "management",
                    "review",
                    "unknown",
                }:
                    raise ValueError("invalid task mapping")
                model, effort = "unknown", "unknown"
                for ts, kind, data in metadata(path, left, right if right is not None else stop):
                    if kind == "context":
                        model, effort = data.get("model") or "unknown", data.get("effort") or "unknown"
                        continue
                    if ts < begin:
                        prior = (data.get("total_token_usage") or {}).get("total_tokens")
                        if type(prior) is int:
                            high = max(high, prior)
                    elif ts < end:
                        profiles.add((model, effort))
                        event: Counter = Counter()
                        high = record(event, data, high)
                        counts.update(event)
                        tasks[task].update(event)
                        if event["observations"]:
                            task_profiles[task].add((model, effort))
                            task_tokens[task][purpose] += event["total_tokens"]
                        purposes[purpose].update(event)
            windows[role] = {**summary(counts), "configured_model": ref[1], "effort": ref[2]}
            totals.update(counts)
        calls = traffic(history, list(roles.values()), begin, end)
    incomplete = [
        role
        for role, item in windows.items()
        if item.get("coverage") == "unavailable" or item.get("unindexed")
    ]
    return {
        "from_epoch": begin,
        "until_epoch": end,
        "windows": windows,
        "incomplete_windows": incomplete,
        "profiles": sorted(profiles),
        "unexpected_models": sorted({m for m, _ in profiles if m != MODEL}),
        "tokens": summary(totals),
        "tool_activity": calls,
        "tasks": {
            k: {
                **summary(v),
                "profiles": sorted(task_profiles[k]),
                "tokens_by_purpose": dict(task_tokens[k]),
            }
            for k, v in tasks.items()
        },
        "purpose": {k: summary(v) for k, v in purposes.items()},
        "warn_tokens": warn or None,
        "warnings": [k for k, v in tasks.items() if warn and v["total_tokens"] >= warn],
    }


def attach_outcomes(report: dict, state: dict) -> None:
    """A local, reviewed task count is not a billing or sales measure."""
    report["accepted_tasks_per_quota"] = None
    for row in state["tasks"]:
        stats = report["tasks"].get(row["task"])
        if not stats or row["task"] == "unassigned":
            continue
        stats["outcome"] = {
            k: row.get(k) for k in ("phase", "sha", "run", "cycle_seconds", "rework", "check")
        }
        complete = (
            row["phase"] == "accepted"
            and report["from_epoch"] <= row["started"] <= row["updated"] < report["until_epoch"]
        )
        # A reviewer-only trace makes development seem almost free. Do not
        # infer the denominator when work is missing or could be unassigned.
        mapped = stats.get("tokens_by_purpose", {})
        valid = (
            not report.get("incomplete_windows")
            and not report["tasks"].get("unassigned", {}).get("total_tokens")
            and mapped.get("development")
            and not mapped.get("unknown")
            and sum(mapped.values()) == stats.get("total_tokens")
            and not any(stats.get(k) for k in ("gaps", "missing", "inconsistent", "out_of_order"))
        )
        stats["accepted_per_million_observed_tokens"] = (
            round(1_000_000 / stats["total_tokens"], 6) if complete and valid else None
        )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("scope", type=Path, help="Local roster and optional explicit turn labels")
    cli.add_argument("--since", type=instant, required=True)
    cli.add_argument("--until", type=instant, required=True)
    cli.add_argument("--warn-tokens", type=int, default=0)
    cli.add_argument("--outcomes", type=Path, help="Optional local handoff status JSON")
    args = cli.parse_args()
    try:
        result = audit(
            Path.home() / ".codex",
            json.loads(args.scope.read_text()),
            args.since,
            args.until,
            args.warn_tokens,
        )
        if args.outcomes:
            attach_outcomes(result, json.loads(args.outcomes.read_text()))
    except (AttributeError, ValueError, KeyError, TypeError, sqlite3.Error, OSError) as exc:
        cli.exit(2, f"Usage unavailable ({type(exc).__name__}). Check scope, time range and local index.\n")
    print(json.dumps(result, indent=2))
