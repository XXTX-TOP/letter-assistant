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

    def test_clock_and_adjacent_aa_do_not_waive_failure(self):
        meta = fixture(self.root, "vm02")
        meta["order"] = ["candidate", "base", "base", "candidate", "candidate", "base"]
        write(self.root / "metadata.json", meta)
        for i, side in enumerate(meta["order"]):
            path = self.root / f"{side}-{i//2+1}.json"
            data = json.loads(path.read_text())
            data.update(clockMinMs=1, clockStepsMs=[1]*8, clockReads=250,
                        programSHA256=meta[side][:1]*64)
            case = next(c for c in data["cases"] if
                        (c["pages"], c["mode"], c["position"]) == (50, "composition", "end"))
            # One more slow sample moves nearest rank 19 from 1 to 2.
            frame = 16 if side == "base" else 15
            for j, r in enumerate(case["samples"]):
                start = j*25
                dom = 1 if j < (19 if side == "base" else 18) else 2
                r.update(inputToDOM=dom, confirmToDOM=dom, inputToFrame=frame, confirmToFrame=frame,
                         dispatchToFrame=frame+1, eventMs=[start, start+1, start+1, start+1+dom, start+1+frame])
            write(path, data)
        result = self.check("fail")
        failure = ["vm02 50 页 composition end inputToDOM P95 增幅超过 15%"]
        self.assertEqual(result["failures"], failure)
        vm = result["machines"][0]
        a, b = (vm["timing50"][k] for k in ("base-1", "candidate-1"))
        self.assertEqual((a["p95"], b["p95"], b["rank"], b["below"], b["tied"]), (1, 2, 19, 18, 2))
        self.assertEqual((a["minObservedMs"], a["clockZeroReads"]), (1, 242))
        self.assertEqual([(x["first"], x["second"], x["deltaMs"]) for x in vm["adjacentAA"]],
                         [("base-1", "base-2", 0), ("candidate-2", "candidate-3", 0)])
        for stem, fields in (("base-2", dict(programSHA256="c"*64)),
                             ("candidate-2", dict(clockStepsMs=[-1]*8)),
                             ("candidate-1", dict(clockStepsMs=[], clockReads=131072))):
            path = self.root / (stem + ".json")
            data = json.loads(path.read_text())
            write(path, dict(data, **fields))
        vm = self.check("fail")["machines"][0]
        self.assertEqual(vm["failures"], failure)
        self.assertEqual(vm["adjacentAA"], [])
        self.assertIsNone(vm["timing50"]["candidate-2"]["programSHA256"])
        self.assertEqual(vm["timing50"]["candidate-2"]["p95"], 2)
        self.assertIsNone(vm["timing50"]["candidate-1"]["minObservedMs"])

        trace = main.__globals__["timing_detail"]
        sample = dict(inputToDOM=1, inputToFrame=4, dispatchToInput=1, dispatchToFrame=5,
                      confirmToDOM=1, confirmToFrame=4, eventMs=[1, 2, 2, 4, 6])
        self.assertIsNone(trace(data, [sample])["programSHA256"])
        self.assertIsNone(trace({}, [sample])["programSHA256"])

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
