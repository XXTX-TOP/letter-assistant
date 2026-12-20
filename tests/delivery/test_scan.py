"""Local derived metadata only. No real document, git mutation, credentials or network."""

import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch

from script.delivery import catalog, results, scan


class ScanTests(unittest.TestCase):
    def test_repeated_and_modified_blobs_and_bad_cache(self):
        a, b = "a" * 40, "b" * 40
        with closing(sqlite3.connect(":memory:")) as db:
            sample = scan.extract(
                'async function createLivePreview(){\n  return "synthetic draft text";\n}'
            )
            self.assertNotIn("synthetic draft text", str(sample))
            with patch.object(
                scan, "blobs", side_effect=lambda missing: {k: sample for k in missing}
            ) as reader:
                items, n = scan.index(db, {"src/a.js": (a, 12), "src/copy.js": (a, 12)})
                self.assertEqual(n, 1)
                self.assertEqual(items["src/a.js"]["symbols"], [["createLivePreview", 1]])
                self.assertEqual(scan.index(db, {"src/renamed.js": (a, 12)})[1], 0)
                self.assertEqual(scan.index(db, {"src/a.js": (a, 12), "src/b.js": (b, 48)})[1], 1)
                reader.assert_called_with({b: 48})
                db.execute("UPDATE code_symbols SET summary='corrupted row'")
                self.assertEqual(scan.index(db, {"src/b.js": (b, 48)})[1], 1)

    def test_literal_dependants_and_scope(self):
        sources = {
            "src/preview.js": "function render() {}",
            "build.py": "parts = ('preview.js',)",
            "tests/preview-input.cjs": "async function previewInput() {}",
            "tests/host.cjs": "require('./preview-input.cjs')",
            "tests/native.py": "p=Path('tests/preview-input.cjs')",
            "script/delivery/qa.py": "from script.delivery import catalog, results",
            "script/delivery/catalog.py": "def route(files): pass",
        }
        mapped = scan.graph({k: scan.extract(s) for k, s in sources.items()}, set(sources))
        self.assertEqual(
            mapped["tests/preview-input.cjs"]["referenced_by"], ["tests/host.cjs", "tests/native.py"]
        )
        self.assertEqual(mapped["src/preview.js"]["referenced_by"], ["build.py"])
        self.assertEqual(mapped["script/delivery/qa.py"]["references"], ["script/delivery/catalog.py"])
        self.assertFalse(scan.eligible("src/vendor/inflate.js", 4096))
        self.assertFalse(scan.eligible("tests/large.js", 2_000_000))
        self.assertFalse(scan.eligible("internal/customer.docx", 3456))
        self.assertTrue(scan.eligible("tests/preview-input.cjs", 6789))

    def test_overlap_and_preview_routing(self):
        pairs = scan.overlap(["src/foo", "src/FONT.js"], ["src/food", "src/font.js", "src/foo/a.js"])
        self.assertEqual(
            {(p["here"], p["peer"]) for p in pairs},
            {("src/FONT.js", "src/font.js"), ("src/foo", "src/foo/a.js")},
        )
        for path in ("tests/preview-input.cjs", "src/preview.js", "tests/live-preview-ui.cjs"):
            plan = catalog.route([path])
            self.assertTrue(set(plan["selected"]) & {"editor", "layout"})
            self.assertTrue({"desktop", "windows", "linux"} <= set(plan["at_integration"]))
        self.assertEqual(results.classify("tests/daily-entry.cjs:73")[0], "HF12")
        self.assertEqual(results.classify("stale page or lost focus")[0], "HF12")
