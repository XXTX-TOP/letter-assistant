"""Synthetic DAG and receipt checks. No external services."""

import json
import tempfile
import unittest
from pathlib import Path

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
