"""Synthetic DAG and receipt checks. No external services."""

import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from threading import Barrier

from script.delivery import handoff, workplan

SHA = "a" * 40
EVIDENCE: dict = dict(sha=SHA, run=41)


def proof() -> dict:
    return dict(
        url="https://github.com/XXTX-TOP/letter-assistant/actions/runs/41",
        databaseId=41,
        headSha=SHA,
        status="completed",
        conclusion="success",
        jobs=[dict(name="regression", status="completed", conclusion="success")],
    )


class Workplan(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)
        self.db = handoff.open_store(self.path)
        self.addCleanup(self.db.close)

    def test_same_commit_review_unlocks_dependent_once(self):
        db = self.db
        pool = [
            v
            for v in json.loads(workplan.POOL.read_text(encoding="utf-8"))
            if v["task"] in ("SAVE-1", "CHECK-2")
        ]
        self.assertEqual(workplan.seed(db, "coord", pool), 2)
        workplan.enable(db, "coord", 1, 10)
        self.assertEqual(workplan.enable(db, "coord", 2, 10), [])
        self.assertEqual(workplan.claim_next(db, "dev06", 11), "SAVE-1")
        self.assertIsNone(workplan.claim_next(db, "dev06", 11))
        workplan.advance(db, "dev06", "SAVE-1", "TESTING", 13, rev=3, sha=SHA)
        workplan.advance(db, "dev06", "SAVE-1", "REVIEW", 17, rev=4, **EVIDENCE)
        with self.assertRaises(ValueError):
            workplan.advance(
                db,
                "dev04",
                "SAVE-1",
                "INTEGRATION",
                19,
                rev=5,
                proof=dict(proof(), headSha="b" * 40),
                **EVIDENCE,
            )
        workplan.advance(db, "dev04", "SAVE-1", "INTEGRATION", 19, rev=5, proof=proof(), **EVIDENCE)
        with self.assertRaises(ValueError):
            workplan.advance(db, "coord", "SAVE-1", "DONE", 20, rev=6, **EVIDENCE)
        self.assertIsNone(workplan.claim_next(db, "dev04", 20))
        for result in ("recorded", "duplicate"):
            self.assertEqual(
                workplan.advance(db, "coord", "SAVE-1", "DONE", 21, rev=6, proof=proof(), **EVIDENCE),
                result,
            )
        current = workplan.snapshot(db, 25)
        self.assertEqual(current["stats"]["seconds"]["TESTING"], 4)
        self.assertEqual(current["stats"]["done"], 1)
        self.assertEqual(current["critical_path"], ["CHECK-2"])
        self.assertEqual(workplan.claim_next(db, "dev04", 25), "CHECK-2")
        self.assertEqual(
            {v["task"]: v["phase"] for v in handoff.snapshot(db, 26)},
            {"SAVE-1": "accepted", "CHECK-2": "working"},
        )

    def item(self, name, owner="dev06", **changes):
        base = dict(
            task=name,
            stage=1,
            owner=owner,
            goal="测试",
            priority="P0",
            deps=[],
            files=["src/example.js"],
            module="合成",
            acceptance="重开保留四图",
            tests=["tests/photo-drafts.cjs"],
            jobs=["regression"],
            next_step="独立复验",
        )
        return {**base, **changes}

    def test_catalog_is_dormant_and_scoped(self):
        db = self.db
        initial = workplan.snapshot(db, 10)
        self.assertFalse(initial["initialized"])
        self.assertEqual(initial["stats"]["counts"]["BACKLOG"], len(initial["tasks"]))
        self.assertTrue(all(v["current"] is None for v in initial["roles"].values()))
        self.assertEqual(set(initial["roles"]), set(handoff.ROLES))
        self.assertEqual({v["owner"] for v in initial["tasks"]}, set(handoff.ROLES))
        self.assertTrue(json.dumps(initial))
        root = Path(__file__).resolve().parents[2]
        for v in initial["tasks"]:
            self.assertTrue(all((root / p).exists() for p in v["files"] + v["tests"]))
        self.assertGreater(workplan.seed(db, "coord"), 0)
        self.assertEqual(workplan.seed(db, "coord"), 0)
        self.assertEqual(handoff.snapshot(db, 11), [])
        for role in ("dev09", "ops"):
            with self.assertRaises(ValueError):
                workplan.claim_next(db, role, 11)
        with self.assertRaises(ValueError):
            workplan.enable(db, "dev06", 1, 11)
        with self.assertRaises(ValueError):
            workplan.enable(db, "coord", 2, 11, tasks=("DEMO-2",))
        self.assertEqual(workplan.enable(db, "coord", 1, 11, tasks=("SAVE-1",)), ["SAVE-1"])
        self.assertEqual(workplan.enable(db, "coord", 1, 11, tasks=("SAVE-1",)), [])
        self.assertEqual(len(handoff.snapshot(db, 12)), 1)
        self.assertIsNone(workplan.claim_next(db, "dev07", 13))

    def test_invalid_graph_and_existing_record_protection(self):
        a = self.item("A")
        b = self.item("B", deps=["A"])
        for bad in (
            [a, a],
            [b],
            [dict(a, deps=["B"]), b],
            [dict(a, stage=2), b],
            [dict(a, files=["src/../packaging"])],
            [dict(a, files=["src/*"])],
            [dict(a, jobs=[])],
        ):
            with self.assertRaises(ValueError):
                workplan.seed(self.db, "coord", bad)
        legacy = dict(
            task="B", owner="dev06", goal="save", contract="old", check="test", rev=1, phase="queued"
        )
        handoff.put(self.db, legacy, 1, required=("regression",))
        with self.assertRaises(ValueError):
            workplan.seed(self.db, "coord", [a, b])
        self.assertFalse(workplan.snapshot(self.db, 2)["initialized"])
        workplan.seed(self.db, "coord", [a])
        with self.assertRaises(ValueError):
            workplan.seed(self.db, "coord", [dict(a, goal="另换目标")])
        with self.assertRaises(ValueError):
            handoff.put(self.db, dict(legacy, task="A"), 3, required=("regression",))
        self.assertEqual(handoff.snapshot(self.db, 4)[0]["contract"], "old")

    def test_concurrent_claim_holds_subtree_and_selects_alternative(self):
        db = self.db
        workplan.seed(
            db,
            "coord",
            [self.item("A", files=["src"]), self.item("B", "dev05", files=["SRC/part/file.js"])],
        )
        workplan.enable(db, "coord", 1, 1)
        barrier = Barrier(2)

        def claim(role):
            with closing(handoff.open_store(self.path)) as other:
                barrier.wait(5)
                return workplan.claim_next(other, role, 2)

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(claim, ("dev06", "dev05")))
        self.assertEqual(results.count(None), 1)
        other = "dev05" if results[0] else "dev06"
        denied = "B" if results[0] else "A"
        with self.assertRaises(ValueError):
            workplan.advance(db, other, denied, "RUNNING", 3, rev=2)
        workplan.seed(db, "coord", [self.item("C", other, files=["src2/file.js"], priority="P2")])
        workplan.enable(db, "coord", 1, 4)
        self.assertEqual(workplan.snapshot(db, 4)["roles"][other]["next"], "C")
        self.assertEqual(workplan.claim_next(db, other, 5), "C")
        workplan.advance(db, other, "C", "BLOCKED", 6, rev=3, reason="NeedHost")
        with self.assertRaises(ValueError):
            workplan.advance(db, other, "C", "RUNNING", 5, rev=4)
        self.assertEqual(workplan.snapshot(db, 10)["stats"]["seconds"]["BLOCKED"], 4)

    def test_review_routing_rework_and_stale_receipts(self):
        db = self.db
        workplan.seed(db, "coord", [self.item("REL", "release")])
        workplan.enable(db, "coord", 1, 1)
        with self.assertRaises(ValueError):
            workplan.advance(db, "dev02", "REL", "RUNNING", 2, rev=2)
        workplan.claim_next(db, "release", 2)
        workplan.advance(db, "release", "REL", "TESTING", 3, rev=3, sha=SHA)
        workplan.advance(db, "release", "REL", "REVIEW", 4, rev=4, **EVIDENCE)
        self.assertEqual(handoff.snapshot(db, 4)[0]["pending"], "sec")
        with self.assertRaises(ValueError):
            workplan.advance(db, "dev04", "REL", "INTEGRATION", 5, rev=5, proof=proof(), **EVIDENCE)
        skipped = proof()
        skipped["jobs"][0]["conclusion"] = "skipped"
        with self.assertRaises(ValueError):
            workplan.advance(db, "sec", "REL", "INTEGRATION", 5, rev=5, proof=skipped, **EVIDENCE)
        workplan.advance(db, "sec", "REL", "FAILED", 5, rev=5, reason="Skipped", **EVIDENCE)
        workplan.advance(db, "release", "REL", "RUNNING", 6, rev=6)
        workplan.advance(db, "release", "REL", "TESTING", 7, rev=7, sha=SHA)
        with self.assertRaises(ValueError):
            workplan.advance(db, "release", "REL", "REVIEW", 8, rev=8, **EVIDENCE)
        self.assertEqual(workplan.snapshot(db, 9)["stats"]["rework"], 1)
        self.assertEqual(handoff.snapshot(db, 9)[0]["phase"], "working")

    def test_waiting_receipt_does_not_lock_owner(self):
        db = self.db
        workplan.seed(
            db, "coord", [self.item("A"), self.item("B", files=["src/safe.js"]), self.item("C", "dev05")]
        )
        workplan.enable(db, "coord", 1, 1)
        self.assertEqual(workplan.claim_next(db, "dev06", 2), "A")
        workplan.advance(db, "dev06", "A", "TESTING", 3, rev=3, sha=SHA)
        self.assertEqual(workplan.claim_next(db, "dev06", 4), "B")
        self.assertIsNone(workplan.claim_next(db, "dev05", 4))
        role = workplan.snapshot(db, 5)["roles"]["dev06"]
        self.assertEqual(role["current"], "B")
        self.assertEqual(role["waiting"], ["A"])

    def test_pending_limit_and_monotonic_claims(self):
        db = self.db
        workplan.seed(
            db, "coord", [self.item(name, files=["src/" + name]) for name in ("A", "B", "C", "D")]
        )
        workplan.enable(db, "coord", 1, 1)
        workplan.claim_next(db, "dev06", 2)
        workplan.advance(db, "dev06", "A", "TESTING", 5, rev=3, sha=SHA)
        original = workplan.snapshot(db, 5)
        self.assertIsNone(workplan.claim_next(db, "dev06", 3))
        with self.assertRaises(ValueError):
            workplan.advance(db, "dev06", "B", "RUNNING", 3, rev=2)
        self.assertEqual(original, workplan.snapshot(db, 5))
        workplan.advance(db, "dev06", "A", "REVIEW", 6, rev=4, **EVIDENCE)
        workplan.advance(db, "dev04", "A", "INTEGRATION", 7, rev=5, proof=proof(), **EVIDENCE)
        self.assertEqual(workplan.claim_next(db, "dev06", 8), "B")
        workplan.advance(db, "dev06", "B", "TESTING", 9, rev=3, sha=SHA)
        self.assertEqual(workplan.claim_next(db, "dev06", 10), "C")
        self.assertIsNone(workplan.claim_next(db, "dev06", 10))
        at_limit = workplan.snapshot(db, 11)
        self.assertEqual(len(at_limit["roles"]["dev06"]["receipts"]), 2)
        with self.assertRaises(ValueError):
            workplan.advance(db, "dev06", "C", "TESTING", 11, rev=3, sha=SHA)
        self.assertEqual(at_limit, workplan.snapshot(db, 11))
        workplan.advance(db, "coord", "A", "DONE", 12, rev=6, proof=proof(), **EVIDENCE)
        workplan.advance(db, "dev06", "C", "TESTING", 13, rev=3, sha=SHA)

    def test_delta_ranking_and_held_files(self):
        db = self.db
        workplan.seed(
            db, "coord", [self.item("A"), self.item("Z", files=["src/b"]), self.item("Y", files=["src/c"])]
        )
        workplan.seed(
            db,
            "coord",
            [
                self.item("R", "dev05", deps=["Z"]),
                self.item("S", "dev05", deps=["Z"]),
                self.item("T", "dev05", deps=["Y"]),
            ],
        )
        workplan.enable(db, "coord", 1, 1)
        status = workplan.snapshot(db, 1)
        self.assertTrue(status["roles"]["dev06"]["next_eligible"])
        self.assertFalse(status["roles"]["dev05"]["next_eligible"])
        self.assertEqual(status["roles"]["dev05"]["next_waiting"], ["Z"])
        self.assertEqual(workplan.claim_next(db, "dev06", 2), "Z")
        workplan.advance(db, "dev06", "Z", "BLOCKED", 3, rev=3, reason="Await")
        workplan.seed(db, "coord", [self.item("U", "dev02", files=["src/b"])])
        workplan.enable(db, "coord", 1, 4)
        self.assertIsNone(workplan.claim_next(db, "dev02", 4))
        self.assertEqual(workplan.claim_next(db, "dev06", 5), "Y")

    def test_legacy_linux_specs_remain_unchanged_and_parity_required(self):
        db = self.db
        linux = next(
            v for v in json.loads(workplan.POOL.read_text(encoding="utf-8")) if v["task"] == "LINUX-1"
        )
        self.assertEqual(linux["jobs"][-1], "linux-parity")
        old = dict(linux, jobs=linux["jobs"][:-1])
        workplan.seed(db, "coord", [old])
        workplan.enable(db, "coord", 1, 1)
        workplan.claim_next(db, "dev02", 2)
        workplan.advance(db, "dev02", "LINUX-1", "TESTING", 3, rev=3, sha=SHA)
        workplan.advance(db, "dev02", "LINUX-1", "REVIEW", 4, rev=4, **EVIDENCE)
        before = handoff.snapshot(db, 4)
        self.assertGreater(workplan.seed(db, "coord"), 0)
        self.assertEqual(before, handoff.snapshot(db, 4))
        self.assertEqual(
            json.loads(db.execute("SELECT spec FROM work_items WHERE task='LINUX-1'").fetchone()[0]), old
        )
        receipt = proof()
        receipt["jobs"] = [dict(receipt["jobs"][0], name=job) for job in old["jobs"]]
        with self.assertRaises(ValueError):
            workplan.advance(db, "dev04", "LINUX-1", "INTEGRATION", 5, rev=5, proof=receipt, **EVIDENCE)
        receipt["jobs"].append(dict(receipt["jobs"][0], name="linux-parity"))
        workplan.advance(db, "dev04", "LINUX-1", "INTEGRATION", 5, rev=5, proof=receipt, **EVIDENCE)
        with self.assertRaises(ValueError):
            workplan.advance(
                db,
                "coord",
                "LINUX-1",
                "DONE",
                6,
                rev=6,
                proof=dict(receipt, jobs=receipt["jobs"][:-1]),
                **EVIDENCE,
            )

    def test_stage_one_has_independent_fallback_per_enabled_role(self):
        workplan.seed(self.db, "coord")
        workplan.enable(self.db, "coord", 1, 1)
        state = workplan.snapshot(self.db, 1)
        by_id = {item["task"]: item for item in state["tasks"]}
        for name, role in state["roles"].items():
            if role["paused"]:
                continue
            self.assertTrue(role["next_eligible"] and role["alternate_eligible"], name)
            first, second = (by_id[role[key]] for key in ("next", "alternate"))
            self.assertFalse(workplan.overlap(first["files"], second["files"]), name)
            self.assertFalse(first["waiting"] or second["waiting"], name)
