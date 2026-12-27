"""Small synthetic checks, no application, GUI or benchmark required."""
import contextlib
import io
import json
from pathlib import Path
import runpy
import tempfile
import unittest

main = runpy.run_path(str(Path(__file__).with_name("report.py")))["main"]


def write(path, data):
    path.write_text(json.dumps(data), encoding="utf-8")


def fixture(root, role="vm01", times=(10, 10, 10), smoke=False):
    root.mkdir()
    pages, count, burst = ([1], 2, 0) if smoke else ([1, 10, 50, 100], 20, 20)
    order = ["base", "candidate", "candidate", "base", "base", "candidate"]
    meta = dict(schema=1, base="a"*40, candidate="b"*40, arch="arm64", role=role, machine=role,
                osVersion="27.3.1", build="26C91", cpus=6, memoryBytes=2**34, pages=pages,
                samples=count, rounds=len(times), burst=burst, order=order[:2*len(times)])
    write(root / "metadata.json", meta)
    proof = dict(fullMatch=True, draftMatch=True, caretMatch=True, previewMatch=True)
    for n, t in enumerate(times, 1):
        for side in ("base", "candidate"):
            stem = f"{side}-{n}"
            write(root / (stem + ".resources.json"), dict(wallMs=3000, cpuMs=600, peakRssBytes=2**25,
                                                          readBytes=None, writeBytes=0, threadsPeak=7))
            cases, bursts = [], []
            for page in pages:
                if burst:
                    bursts.append(dict(pages=page, pagesAfter=page, count=burst, inputToFrame=3,
                                       dispatchToFrame=9, **proof))
                for mode in ("plain", "composition"):
                    for pos in ("end", "middle"):
                        frame = t if (side, page, mode, pos) == ("candidate", 100, "plain", "middle") else 10
                        row = dict(inputToDOM=1, inputToFrame=frame, dispatchToInput=1, dispatchToFrame=frame+1)
                        if mode == "composition":
                            row.update(confirmToDOM=1, confirmToFrame=frame)
                        cases.append(dict(pages=page, pagesAfter=page, paragraphs=10*page, mode=mode,
                                          position=pos, editPage=page if pos == "end" else (page+1)//2,
                                          samples=[row]*count, **proof))
            write(root / (stem + ".json"), dict(schema=1, cases=cases, bursts=bursts, clockMinMs=.001))
    return meta


class ReportTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / "a"

    def check(self, status, *args):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            code = main([str(self.root), *args])
        summary = json.loads((self.root / "summary.json").read_text())
        self.assertEqual(summary["status"], status, summary["failures"])
        self.assertEqual(code, int(status == "fail"))
        self.assertTrue((self.root / "report.md").stat().st_size)
        return summary

    def test_nearest_rank_and_threshold(self):
        fixture(self.root, times=(10, 11.5, 40))
        path = self.root / "candidate-1.json"
        data = json.loads(path.read_text())
        for i, sample in enumerate(data["cases"][0]["samples"], 1):
            sample["inputToDOM"] = i/10
        write(path, data)
        result = self.check("pass")["machines"][0]
        first = next(m for m in result["metrics"] if m["metric"] == "inputToDOM" and m["mode"] == "plain")
        self.assertEqual(first["rounds"][0]["candidate"], {"p50": 1, "p95": 1.9, "p99": 2})
        self.assertIsNone(result["resources"][0]["base"]["readBytes"])

    def test_smoke_never_accepts(self):
        fixture(self.root, times=(10,), smoke=True)
        self.check("smoke", "--smoke")
        self.check("fail")

    def test_bad_values_and_missing_round(self):
        fixture(self.root)
        path = self.root / "base-1.json"
        raw = path.read_text()
        for field, value in (("samples", []), ("draftMatch", False), ("previewMatch", 1),
                             ("fullMatch", None), ("caretMatch", False), ("position", "middle")):
            data = json.loads(raw)
            data["cases"][0][field] = value
            write(path, data)
            self.check("fail")
        for value in (False, -1, None, float("nan"), float("inf")):
            data = json.loads(raw)
            data["cases"][0]["samples"][0]["inputToDOM"] = value
            write(path, data)
            self.check("fail")
        data = json.loads(raw)
        data["bursts"][0]["count"] -= 1
        write(path, data)
        self.check("fail")
        path.write_text(raw)
        (self.root / "candidate-3.resources.json").unlink()
        self.check("fail")

    def test_identity_and_interleaving(self):
        meta = fixture(self.root)
        for key, value in (("order", ["base", "candidate"]*3), ("samples", 19), ("arch", "x86_64"),
                           ("candidate", "bad"), ("rounds", 2), ("pages", [1, 10]), ("burst", 0)):
            write(self.root / "metadata.json", dict(meta, **{key: value}))
            self.check("fail")

    def test_verify_independent_machines(self):
        fixture(self.root)
        second = self.root.parent / "b"
        meta = fixture(second, "vm02", (10, 11.51, 11.51))
        result = self.check("fail", "--verify", str(second))
        self.assertFalse(result["machines"][0]["failures"])
        self.assertEqual(len(result["machines"][1]["failures"]), 1)
        for key, value in (("machine", "vm01"), ("candidate", "c"*40), ("build", "26C92")):
            write(second / "metadata.json", dict(meta, **{key: value}))
            self.assertIn(key if key != "machine" else "机器", self.check("fail", "--verify", str(second))["failures"][-1])
        fixture(second.parent / "c", "vm02")
        self.check("pass", "--verify", str(second.parent / "c"))


if __name__ == "__main__":
    unittest.main()
