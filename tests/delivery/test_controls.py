"""Small synthetic tests. No live Codex home, accounts, documents, networking or agent calls."""

import json
import sqlite3
import tempfile
import unittest
from collections import Counter
from contextlib import closing
from pathlib import Path
from uuid import UUID

from script.delivery import checks, handoff, incremental, usage

TASK = dict(task="SYN-1", owner="dev06", goal="save", contract="receipt.v1", check="four-photos")
REV = dict(sha="a" * 40, run=123)
A, B = str(UUID(int=1)), str(UUID(int=2))


def receipt(sha="b" * 40, run=124):
    return dict(
        url="https://github.com/XXTX-TOP/letter-assistant/actions/runs/" + str(run),
        databaseId=run,
        headSha=sha,
        status="completed",
        conclusion="success",
        jobs=[dict(name="photos", status="completed", conclusion="success")],
    )


class Queue(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.db = handoff.open_store(self.folder)
        self.addCleanup(self.db.close)

    def submit(self, rev, phase, **extra):
        jobs = ("photos",) if phase == "queued" else ()
        return handoff.put(self.db, {**TASK, "rev": rev, "phase": phase, **extra}, rev, required=jobs)

    def test_coalescing_order_and_restart(self):
        self.submit(1, "queued")
        self.assertEqual(self.submit(1, "queued"), "duplicate")
        with self.assertRaises(ValueError):
            self.submit(1, "queued", change="other")
        self.submit(2, "working")
        self.assertEqual(self.submit(3, "working", change="caption"), "coalesced")
        self.assertEqual(self.submit(2, "working"), "stale")
        with closing(handoff.open_store(self.folder)) as reopened:
            self.assertEqual(handoff.snapshot(reopened, 5)[0]["change"], "caption")
            self.assertIsNone(handoff.claim(reopened, "dev06", 5))
            self.assertEqual(reopened.execute("SELECT count(*) FROM events").fetchone()[0], 2)

    def test_expired_or_wrong_receipt_does_not_deliver_again(self):
        self.submit(1, "queued")
        first = handoff.claim(self.db, "dev06", 2)
        assert first is not None
        t = first["ticket"]
        with closing(handoff.open_store(self.folder)) as db:
            self.assertIsNone(handoff.claim(db, "dev06", 3))
            second = handoff.claim(db, "dev06", 92)
            assert second is not None
            t2 = second["ticket"]
        self.assertFalse(handoff.ack(self.db, "dev06", t, 93))
        self.assertFalse(handoff.ack(self.db, "dev02", t2, 93))
        self.assertTrue(handoff.ack(self.db, "dev06", t2, 93))
        self.assertFalse(handoff.ack(self.db, "dev06", t2, 94))
        self.assertIsNone(handoff.claim(self.db, "dev06", 1000))

    def test_block_and_review_preserve_ownership_and_evidence(self):
        self.submit(1, "queued")
        self.submit(2, "blocked", reason="CI")
        self.assertIsNotNone(handoff.claim(self.db, "coord", 3))
        self.submit(3, "working")
        self.submit(4, "review", **REV)
        self.assertIsNotNone(handoff.claim(self.db, "dev04", 4))
        with self.assertRaises(ValueError):
            self.submit(5, "accepted", run=REV["run"], sha="b" * 40)
        self.submit(5, "rework", reason="stale", **REV)
        self.submit(6, "working")
        with self.assertRaises(ValueError):
            self.submit(7, "review", **REV)
        self.submit(7, "review", sha="b" * 40, run=124)
        p = {**TASK, "rev": 8, "phase": "accepted", "sha": "b" * 40, "run": 124}
        handoff.put(self.db, p, 8, receipt())
        row = handoff.snapshot(self.db, 8)[0]
        self.assertEqual((row["rework"], row["cycle_seconds"], row["pending"]), (1, 7, None))
        with self.assertRaises(ValueError):
            self.submit(9, "working")

    def test_no_unscoped_data_or_transitions(self):
        bad: list[dict] = [
            {"owner": "all"},
            {"message": "content"},
            {"check": "/tmp/private"},
            {"run": True},
            {"sha": "abc"},
        ]
        for extra in bad:
            with self.assertRaises(ValueError):
                self.submit(1, "queued", **extra)
        self.submit(1, "queued")
        for extra in [{"owner": "dev07"}, {"contract": "other"}]:
            with self.assertRaises(ValueError):
                self.submit(2, "working", **extra)
        for rev, phase in [(2, "blocked"), (2, "accepted"), (4, "working")]:
            with self.assertRaises(ValueError):
                self.submit(rev, phase)

    def test_skipped_and_wrong_run_are_not_success(self):
        p = {**TASK, "rev": 3, "phase": "accepted", "sha": "b" * 40, "run": 124}
        bad = receipt()
        bad["jobs"][0]["conclusion"] = "skipped"
        for record in [bad, receipt("a" * 40), receipt(run=125), {**receipt(), "conclusion": "cancelled"}]:
            with self.assertRaises(ValueError):
                handoff.check_pass(p, record, ("photos",))
        with self.assertRaises(ValueError):
            handoff.check_pass(p, receipt(), ("photos", "other"))

    def test_cannot_drop_a_gate_on_acceptance(self):
        p = {**TASK, "rev": 1, "phase": "queued"}
        with self.assertRaises(ValueError):
            handoff.put(self.db, p, 1)
        handoff.put(self.db, p, 1, required=("photos", "visual"))
        self.submit(2, "working")
        self.submit(3, "review", **REV)
        done = {**TASK, **REV, "rev": 4, "phase": "accepted"}
        proof = receipt(REV["sha"], REV["run"])
        with self.assertRaises(ValueError):
            handoff.put(self.db, done, 4, proof, ("photos",))
        with self.assertRaises(ValueError):
            handoff.put(self.db, done, 4, proof)
        self.assertEqual(handoff.snapshot(self.db, 4)[0]["phase"], "review")
        proof["jobs"].append(dict(name="visual", status="completed", conclusion="success"))
        self.assertEqual(handoff.put(self.db, done, 5, proof), "recorded")

    def test_special_routes_are_single_recipient(self):
        for owner in ("ops", "release"):
            self.assertEqual(handoff.recipient(owner, "blocked"), "sec")
            self.assertEqual(handoff.recipient(owner, "review"), "sec")
        self.assertEqual(handoff.recipient("sec", "review"), "coord")
        self.assertIsNone(handoff.recipient("dev02", "working"))


def count(total):
    return {
        "total_token_usage": {"total_tokens": total},
        "last_token_usage": dict(
            input_tokens=10,
            cached_input_tokens=8,
            output_tokens=2,
            reasoning_output_tokens=1,
            total_tokens=12,
        ),
    }


class Usage(unittest.TestCase):
    def test_counter_integrity(self):
        stats: Counter = Counter()
        high = -1
        for item in [count(10**9), count(10**9), count(2), {}, count(10**9 + 14), count(10**9 + 15)]:
            high = usage.record(stats, item, high)
        self.assertEqual((stats["total_tokens"], stats["cached_input_tokens"]), (24, 16))
        self.assertEqual(
            [stats[k] for k in ("out_of_order", "repeated", "missing", "gaps", "inconsistent")], [1] * 5
        )
        self.assertIsNone(usage.summary(Counter())["input_tokens"])
        self.assertIsNone(usage.summary(stats)["model_calls"])

    def test_only_complete_matched_tasks_receive_a_rate(self):
        report: dict = {"from_epoch": 10, "until_epoch": 20, "tasks": {"SYN": {"total_tokens": 200000}}}
        record = dict(task="SYN", started=8, updated=13, phase="accepted")
        task = report["tasks"]["SYN"]
        task["tokens_by_purpose"] = {"development": 190000, "review": 10000}
        usage.attach_outcomes(report, {"tasks": [record]})
        self.assertIsNone(task["accepted_per_million_observed_tokens"])
        usage.attach_outcomes(report, {"tasks": [dict(record, started=10)]})
        self.assertEqual(task["accepted_per_million_observed_tokens"], 5)
        report["incomplete_windows"] = ["dev02"]
        usage.attach_outcomes(report, {"tasks": [dict(record, started=11)]})
        self.assertIsNone(task["accepted_per_million_observed_tokens"])
        self.assertIsNone(report["accepted_tasks_per_quota"])

    def test_partial_or_review_only_trace_does_not_measure_delivery_efficiency(self):
        proof = {"tasks": [dict(task="SYN", started=10, updated=11, phase="accepted")]}
        for amounts, extra in [
            ({"review": 12}, {}),
            ({"development": 10}, {}),
            ({"development": 10, "unknown": 2}, {}),
            ({"development": 12}, {"unassigned": {"total_tokens": 9000}}),
        ]:
            task: dict = {"total_tokens": 12, "tokens_by_purpose": amounts}
            report = {"from_epoch": 8, "until_epoch": 15, "tasks": {"SYN": task, **extra}}
            usage.attach_outcomes(report, proof)
            self.assertIsNone(task["accepted_per_million_observed_tokens"])

    def test_source_boundaries(self):
        with self.assertRaises(ValueError):
            usage.instant("2026-12-16")
        with self.assertRaises(ValueError):
            usage.roster({"threads": {"one": A, "two": A}})
        with self.assertRaises(ValueError):
            usage.audit(Path("unused"), {}, 0, 86401)

    def test_window_and_privacy(self):
        with tempfile.TemporaryDirectory() as td:
            home = Path(td)
            folder = home / "sessions"
            folder.mkdir()
            roll = folder / (A + ".jsonl")
            rows = [
                ("turn_context", {"model": "gpt-test", "effort": "high"}),
                ("event_msg", {"type": "token_count", "info": count(500000)}),
                ("response_item", {"type": "message", "text": "secret" * 100000}),
                ("event_msg", {"type": "token_count", "info": count(500012)}),
                ("event_msg", {"type": "token_count", "info": count(500024)}),
            ]
            text = "".join(
                json.dumps(
                    {"timestamp": f"1970-01-01T00:00:0{i}Z", "type": kind, "payload": p},
                    separators=(",", ":"),
                )
                + "\n"
                for i, (kind, p) in enumerate(rows)
            )
            roll.write_bytes(text.encode())
            with closing(sqlite3.connect(home / "state_5.sqlite")) as s:
                s.execute("CREATE TABLE threads(id,rollout_path,model,reasoning_effort)")
                s.execute("INSERT INTO threads VALUES(?,?,?,?)", (A, str(roll), usage.MODEL, "high"))
                s.commit()
            with closing(sqlite3.connect(home / "thread_history_1.sqlite")) as h:
                h.execute(
                    "CREATE TABLE thread_turns(thread_id,turn_id,started_at,completed_at,rollout_byte_offset,rollout_end_byte_offset,status,error_json)"
                )
                h.execute(
                    "INSERT INTO thread_turns VALUES(?,?,?,?,?,?,?,?)",
                    (A, "t", 0, 10, 0, len(text), "completed", None),
                )
                h.execute(
                    "INSERT INTO thread_turns VALUES(?,?,?,?,?,?,?,?)",
                    (
                        B,
                        "t2",
                        0,
                        8,
                        0,
                        0,
                        "failed",
                        json.dumps({"codexErrorInfo": "usageLimitExceeded", "message": "secret"}),
                    ),
                )
                h.execute("CREATE TABLE thread_items(thread_id,item_type,created_at_ms,item_json)")
                for role in (B, B, "not-enrolled"):
                    item = {
                        "arguments": {"threadId": role, "prompt": "secret"},
                        "tool": "read_thread",
                        "status": "completed",
                    }
                    h.execute(
                        "INSERT INTO thread_items VALUES(?,?,?,?)",
                        (A, "mcpToolCall", 3000, json.dumps(item)),
                    )
                h.commit()
            scope = {
                "threads": {"dev06": A, "dev07": B},
                "turns": {"t": {"task": "SYN", "purpose": "review"}},
            }
            report = usage.audit(home, scope, 2, 4, 5)
            self.assertEqual(report["tasks"]["SYN"]["total_tokens"], 12)
            self.assertEqual(report["tasks"]["SYN"]["profiles"], [("gpt-test", "high")])
            self.assertEqual(report["tasks"]["SYN"]["tokens_by_purpose"], {"review": 12})
            self.assertEqual(report["purpose"]["review"]["cache_share"], 0.8)
            self.assertEqual(report["unexpected_models"], ["gpt-test"])
            self.assertEqual(report["warnings"], ["SYN"])
            self.assertEqual(report["tool_activity"]["reads"], 2)
            self.assertEqual(report["tool_activity"]["reads_in_same_pair_slot"], 1)
            self.assertEqual(report["windows"]["dev07"]["coverage"], "unavailable")
            states = usage.indexed_state(home, scope)
            self.assertEqual(states[0]["indexed_status"], "completed")
            self.assertTrue(states[1]["usage_limited"])
            self.assertNotIn("secret", json.dumps(states))
            for hidden in (A, B, "secret", td):
                self.assertNotIn(hidden, json.dumps(report))


class Plan(unittest.TestCase):
    def test_unknown_core_and_mixed_changes_need_review(self):
        self.assertFalse(checks.plan(["AGENTS.md", "script/delivery/usage.py"])["require_full_review"])
        for files in [[], ["unknown"], ["packaging/install"], ["src/font.js", "office/AGENTS.md"]]:
            self.assertTrue(checks.plan(files)["require_full_review"])
        self.assertIn("Word/WPS host", checks.plan(["office/word/commands.js"])["review"])


class Build(unittest.TestCase):
    def test_verifies_both_the_sources_and_the_generated_page(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td).resolve()
            for name in incremental.FILES + ("src/editor.js", "fonts/fake"):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("v1")
            (root / "build.py").write_text(
                "from pathlib import Path\nimport sys\n"
                "dist = Path('dist/macos' if '--macos' in sys.argv else 'dist')\n"
                "dist.mkdir(parents=True, exist_ok=True)\n"
                "(dist/'LetterAssistant.html').write_bytes(Path('src/editor.js').read_bytes())\n"
            )
            self.assertEqual(incremental.build(root, False), "built")
            self.assertEqual(incremental.build(root, False), "reused")
            (root / "packaging/font_payload.py").write_text("v2")
            self.assertEqual(incremental.build(root, False), "built")
            self.assertEqual(incremental.build(root, False), "reused")
            self.assertEqual(incremental.build(root, True), "built")
            target = root / "dist/LetterAssistant.html"
            target.write_text("corrupt")
            self.assertEqual(incremental.build(root, False), "built")
            self.assertEqual(target.read_text(), "v1")
            (root / "src/editor.js").write_text("v2")
            self.assertEqual(incremental.build(root, False), "built")
            self.assertEqual(target.read_text(), "v2")
            (root / "fonts/fake").write_text("v2")
            self.assertEqual(incremental.build(root, False), "built")
            self.assertEqual(incremental.build(root, True), "built")
            self.assertEqual((root / "dist/macos/LetterAssistant.html").read_text(), "v2")
