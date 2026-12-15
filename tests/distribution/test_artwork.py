"""Small synthetic checks. Run with python3 -B tests/distribution/test_artwork.py."""
import base64
import html
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from urllib.parse import quote

from artwork import BITMAPS, artwork_hits, read_file, read_terms, references, term_hits


class ArtworkTests(unittest.TestCase):
    def test_raw_and_encoded(self):
        raw = bytes(range(64))
        data = b"prefix:" + base64.b64encode(raw) + b" suffix"
        self.assertEqual(artwork_hits(data, {"sample": raw}), {"sample": ["base64"]})
        self.assertEqual(artwork_hits(raw, {"sample": raw}), {"sample": ["raw"]})
        self.assertEqual(artwork_hits(raw[:-1], {"sample": raw}), {})

    def test_vector_encodings_and_fragment(self):
        path = "M1 1 " + "L2 2 " * 48
        text = '<svg viewBox="0 0 5 5"><path d="' + path + '"/></svg>'
        refs = {"sample": text.encode()}
        for kind, s in (("raw", text), ("uri", quote(text, safe="")),
                        ("escaped", html.escape(text)), ("json", json.dumps(text)[1:-1])):
            with self.subTest(kind=kind):
                self.assertIn(kind, artwork_hits(s.encode(), refs)["sample"])
        self.assertEqual(artwork_hits(path.encode(), refs), {"sample": ["geometry-fragment"]})

    def test_manifest_is_complete(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            assets = root / "src/assets"
            assets.mkdir(parents=True)
            for name in BITMAPS:
                (root / "src" / name).write_bytes(name.encode())
            manifest = assets / "brand-vectors.json"
            manifest.write_text("{}", encoding="utf-8")
            with self.assertRaises(ValueError):
                references(root)
            manifest.write_text(json.dumps({k: "<svg/>" for k in ("gold", "seal", "color", "paper")}))
            self.assertEqual(len(references(root)), 13)
            with self.assertRaises(ValueError):
                read_file(assets)

    def test_local_words_return_only_indices(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "terms"
            path.write_text("One\n\n样例\nThree", encoding="utf-8-sig")
            terms = read_terms(path)
            for codec in ("utf-8", "utf-16le", "utf-16be"):
                self.assertEqual(term_hits("样例".encode(codec), terms), [2])
            self.assertEqual(term_hits(b"unrelated", terms), [])


if __name__ == "__main__":
    unittest.main()
