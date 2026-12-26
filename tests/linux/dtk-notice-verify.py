"""Inspect the independent synthetic .lanotice and DOCX pair, no renderer."""
import json
import sys
from pathlib import Path
from zipfile import ZipFile
import xml.etree.ElementTree as ET

root = Path(sys.argv[1])
source = json.loads((root / "新稿.lanotice").read_bytes())
assert source["format"] == "letter-assistant.dtk.notice" and source["version"] == 1
fields = source["fields"]
assert fields == {
    "topic": "关于设备检查的通知", "to": "各位业主:", "body": "第一段 <A&B>。\n第二段。",
    "issuer": "合成服务中心", "date": "2024-02-29",
}
with ZipFile(root / "合成通知.docx") as z:
    assert z.testzip() is None and len(z.namelist()) == len(set(z.namelist()))
    assert all(not name.startswith("word/fonts/") for name in z.namelist())
    for name in z.namelist():
        if name.endswith((".xml", ".rels")):
            part = ET.fromstring(z.read(name))
            assert all(i.get("TargetMode") != "External" for i in part.iter())
    doc = ET.fromstring(z.read("word/document.xml"))
n = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
ps = doc.findall(f"./{n}body/{n}p")
lines = ["".join(t.text or "" for t in p.iter(n+"t")) for p in ps]
assert lines == [fields["topic"], "各位业主：", *fields["body"].splitlines(), fields["issuer"], "2024年2月29日"]
assert all(p.find(".//"+n+"ind").get(n+"firstLine")=="560" for p in ps[2:4])
assert ps[0].find(".//"+n+"b") is not None
assert ps[0].find(".//"+n+"u") is None
assert ps[-2].find(".//"+n+"keepNext") is not None
assert doc.find(".//"+n+"tbl") is None and doc.find(".//"+n+"footerReference") is None
assert [doc.find(".//"+n+"pgSz").get(n+k) for k in ("w","h")] == ["11906","16838"]
print("PASS A4, six exact paragraphs, escaped text, 560 twips, keep signature with date, no external targets, no font binaries")
