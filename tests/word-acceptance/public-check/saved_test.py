"""Small, in-memory faults on a single four-picture synthetic reference."""
import io
import json
from pathlib import Path
import sys
import unittest
from zipfile import ZipFile

from saved_copy import MAIN, review, sample, unpack


def save(files):
    stream=io.BytesIO()
    with ZipFile(stream,"w") as doc:
        for name,data in files.items():
            doc.writestr(name,data)
    return stream.getvalue()


class SavedCopy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.target=sample(cls.root,"four","edited")

    def verify_failure(self, parts):
        data=save(parts)
        result=review(self.root,"four",data)
        self.assertFalse(result["strictDateOnly"])
        self.assertFalse(result["hostVerified"])
        self.assertIsNone(result["pages"])
        self.assertNotIn("external-synthetic",json.dumps(result,ensure_ascii=False))
        self.assertEqual(unpack(data),parts)
        return result,[(e["code"],e.get("paragraph")) for e in result["differences"]]

    def test_multiple_changes_surface_together(self):
        p=unpack(self.target)
        x,y="word/media/image5.png","word/media/image6.png"
        p[x],p[y]=p[y],p[x]
        p[MAIN]=p[MAIN].replace(b"11-007",b"11-008").replace(
            "入口示意图".encode(),b"external-synthetic")
        p["word/footer1.xml"]=p["word/footer1.xml"].replace(b"NUMPAGES",b"PAGE")
        result,codes=self.verify_failure(p)
        for expected in [("number",3),("image.orderOrBytes",20),("image.orderOrBytes",22),
                         ("photo.caption",21),("page.footers",None)]:
            self.assertIn(expected,codes)
        self.assertEqual(result["parts"]["changed"],["word/footer1.xml",x,y])
        self.assertEqual(result["parts"]["otherUnchanged"],8)

    def test_breaks_in_number_and_signoff_stay_visible(self):
        p=unpack(self.target)
        br=b"</w:t><w:br/><w:t>"
        p[MAIN]=p[MAIN].replace(b"11-007",b"11-"+br+b"007").replace(
            "12月16日".encode(),"12月".encode()+br+"16日".encode())
        result,codes=self.verify_failure(p)
        self.assertIn(("number",3),codes)
        self.assertIn(("date",30),codes)
        self.assertEqual([e["paragraph"] for e in result["differences"] if e.get("breaks")],[3,30])

    def test_direct_formatting_is_located_without_echoing_text(self):
        p=unpack(self.target)
        prefix,body=p[MAIN].split("本函为".encode(),1)
        start=prefix.rindex(b"<w:rPr>")
        piece=prefix[start:].replace(b"000000",b"FF0000").replace(
            b"</w:rPr>",b'<w:u w:val="single"/><w:b/></w:rPr>')
        p[MAIN]=prefix[:start]+piece+"本函为".encode()+body
        result,codes=self.verify_failure(p)
        self.assertIn(("run.direct",19),codes)
        self.assertEqual(next(x["attributes"] for x in result["differences"]
                              if x["code"]=="run.direct"),["b","color","u"])
        self.assertNotIn("本函为",json.dumps(result,ensure_ascii=False))

    def test_a_word_run_split_is_xml_drift_not_a_font_change(self):
        p=unpack(self.target)
        prefix,body=p[MAIN].split("本函为".encode(),1)
        start=prefix.rindex(b"<w:r>")
        p[MAIN]=prefix+"本函为".encode()+b"</w:t></w:r>"+prefix[start:]+body
        _,codes=self.verify_failure(p)
        self.assertEqual(codes,[("main.xmlDiffersFromTarget",None)])

    def test_metadata_only_does_not_relax_the_result(self):
        p=unpack(self.target)
        p["docProps/external-synthetic.xml"]=b"<synthetic/>"
        result,codes=self.verify_failure(p)
        self.assertEqual(result["parts"]["extraCount"],1)
        self.assertEqual(codes,[("package.inventoryOrContent",None)])

    def test_paragraph_insertion_stops_slot_inference(self):
        p=unpack(self.target)
        p[MAIN]=p[MAIN].replace(b"<w:body>",b"<w:body><w:p/>",1)
        _,codes=self.verify_failure(p)
        self.assertIn(("paragraph.count",1),codes)
        self.assertNotIn(("number",3),codes)
        self.assertNotIn(("date",30),codes)

    def test_unresolved_footer_never_passes(self):
        p=unpack(self.target)
        del p["word/footer1.xml"]
        result,codes=self.verify_failure(p)
        self.assertEqual(result["status"],"unverified")
        self.assertIn(("story.unsupported",None),codes)
        self.assertIn("word/footer1.xml",result["parts"]["missing"])

    def test_repacking_same_parts_never_proves_a_host_run(self):
        result=review(self.root,"four",save(unpack(self.target)))
        self.assertTrue(result["strictDateOnly"])
        self.assertEqual(result["differences"],[])
        self.assertEqual(result["parts"]["otherExpected"],11)
        self.assertEqual(result["parts"]["otherUnchanged"],11)
        self.assertFalse(result["hostVerified"])
        self.assertIsNone(result["pages"])


if __name__=="__main__":
    if len(sys.argv)!=2:
        raise SystemExit("saved_test.py REFERENCE")
    SavedCopy.root=Path(sys.argv.pop())
    unittest.main(verbosity=2)
