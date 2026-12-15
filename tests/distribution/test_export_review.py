"""Synthetic, in-memory OOXML parts for the unbranded photo export checker."""
import base64
import io
import json
import unittest
from zipfile import ZipFile

from export_review import A, R, REL, W, check


def bundle(parts):
    temp = io.BytesIO()
    with ZipFile(temp, "w") as archive:
        for name, raw in parts.items():
            archive.writestr(name, raw)
    return temp.getvalue()


def draft(parts, captions):
    blocks = []
    for index, label in enumerate(captions):
        content = base64.b64encode(parts[f"word/media/{index}.png"]).decode()
        blocks.append({"kind": "photo", "caption": label,
                       "pics": [{"url": "data:image/png;base64," + content}]})
    return json.dumps({"blocks": blocks}).encode()


class PhotoReviewTests(unittest.TestCase):
    def setUp(self):
        rels, body, parts = [], [], {}
        self.captions = ["Photo group " + str(n) for n in range(4)]
        for index, label in enumerate(self.captions):
            parts[f"word/media/{index}.png"] = f"sample bytes {index}".encode()
            rels.append(f'<Relationship Id="img{index}" Target="media/{index}.png" '
                        f'Type="{R[1:-1]}/image"/>')
            body.append(f'<w:p><w:r><a:blip r:embed="img{index}"/></w:r></w:p>'
                        f'<w:p><w:r><w:t>{label}</w:t></w:r></w:p>')
        parts["word/document.xml"] = (
            f'<w:document xmlns:w="{W[1:-1]}" xmlns:a="{A[1:-1]}" xmlns:r="{R[1:-1]}">'
            f'<w:body>{"".join(body)}</w:body></w:document>')
        parts["word/_rels/document.xml.rels"] = (
            f'<Relationships xmlns="{REL[1:-1]}">{"".join(rels)}</Relationships>')
        self.parts = parts
        self.draft = draft(parts, self.captions)

    def inspect(self):
        return check(bundle(self.parts), self.draft, {}, [], False)

    def test_photo_groups(self):
        report = self.inspect()
        self.assertEqual((report["groups"], report["pictures"], report["fonts"]), (4, 4, []))
        self.assertFalse(report["office_rendered"])

    def test_wrong_caption_or_media_order(self):
        self.draft = draft(self.parts, self.captions[::-1])
        with self.assertRaisesRegex(ValueError, "captions differ"):
            self.inspect()
        self.draft = draft(self.parts, self.captions)
        a, b = "word/media/0.png", "word/media/1.png"
        self.parts[a], self.parts[b] = self.parts[b], self.parts[a]
        with self.assertRaisesRegex(ValueError, "Picture order"):
            self.inspect()

    def test_extra_content(self):
        for key, error in (("word/media/extra.png", "Orphan media"),
                           ("word/fonts/extra.odttf", "Unreferenced"),
                           ("word/embeddings/extra.bin", "Unexpected binary part")):
            with self.subTest(part=key):
                self.parts[key] = b"unrelated"
                with self.assertRaisesRegex(ValueError, error):
                    self.inspect()
                del self.parts[key]

    def test_secondary_parts(self):
        self.parts["word/header1.xml"] = f'<a:blip xmlns:a="{A[1:-1]}"/>'
        with self.assertRaisesRegex(ValueError, "outside main"):
            self.inspect()
        del self.parts["word/header1.xml"]
        key = "word/_rels/document.xml.rels"
        self.parts[key] = self.parts[key].replace('Id="img0"', 'Id="img0" TargetMode="External"')
        with self.assertRaisesRegex(ValueError, "External"):
            self.inspect()

    def test_terms_split_across_runs(self):
        key = "word/document.xml"
        self.parts[key] = self.parts[key].replace("Photo group 1", "Sam</w:t><w:t>ple")
        with self.assertRaisesRegex(ValueError, "term in XML"):
            check(bundle(self.parts), self.draft, {}, ["Sample"], False)


if __name__ == "__main__":
    unittest.main()
