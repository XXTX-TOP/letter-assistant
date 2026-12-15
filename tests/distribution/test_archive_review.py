"""Targeted synthetic nested-archive checks, with no downloaded fixtures."""
import base64
import io
import unittest
from zipfile import ZipFile

from archive_review import ENGINE, check, members


def pack(files):
    buf = io.BytesIO()
    with ZipFile(buf, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


class ArchiveTests(unittest.TestCase):
    def test_nested_asset_is_not_skipped(self):
        example = b"sample bitmap content"
        base = pack({"word/body.xml": base64.b64encode(example)})
        result = check(pack({ENGINE + "base.zip": base}), "dot", False, {"x": example}, [])
        self.assertEqual(result["status"], "hold")
        self.assertEqual(list(result["artwork"].values()), [{"x": ["base64"]}])
        self.assertIn("project", result["missing_texts"])

    def test_ambiguous_input(self):
        for inner in ({"X": "1", "x": "2"}, {"../member": "3"}):
            with self.assertRaisesRegex(ValueError, "Unexpected part"):
                members(pack({ENGINE + "base.zip": pack(inner)}), "dot")
        with self.assertRaisesRegex(ValueError, "Missing engine"):
            members(pack({"examples.txt": "example"}), "lab")

    def test_unknown_font(self):
        with self.assertRaisesRegex(ValueError, "no-font"):
            check(pack({"word/engine.js": "x", "Word-Check.html": "x", "font.otf": "x"}),
                  "lab", False, {}, [])


if __name__ == "__main__":
    unittest.main()
