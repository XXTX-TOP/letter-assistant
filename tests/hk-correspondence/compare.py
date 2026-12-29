"""Compare actual PDF text per page with the DOM and native Word paragraphs."""
from pathlib import Path
import json
import sys
import zipfile
import xml.etree.ElementTree as ET
import fitz

root = Path(sys.argv[1])
w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def norm(text):
    return "".join(text.split())


for name, expected in (("test", 1), ("multi", 2)):
    pages = [norm(t) for t in json.loads((root / (name + ".pages.json")).read_text(encoding="utf-8"))]
    assert len(pages) == expected
    with zipfile.ZipFile(root / (name + ".docx")) as z:
        assert not z.testzip()
        assert not any(s.startswith(("word/media/", "word/fonts/")) for s in z.namelist())
        for s in z.namelist():
            ET.fromstring(z.read(s))
        raw = z.read("word/document.xml")
        assert b'zh-HK' in raw and b'zh-CN' not in raw
        doc = ET.fromstring(raw)
        ps = doc.findall(f"{w}body/{w}p")
        values = ["".join(t.text or "" for t in p.iter(w+"t")) for p in ps]
        assert norm("".join(values)) == "".join(pages)
        assert len(list(doc.iter(w+"tab"))) >= 2
        assert ps[-1].find(f"{w}pPr/{w}jc").get(w+"val") == "left"
        assert ps[values.index("（例文　代行）")].find(f"{w}pPr/{w}jc").get(w+"val") == "right"
        assert any(p.get(w+"firstLine") == "520" for p in doc.iter(w+"ind"))
        assert any(p.get(w+"pos") == "520" for p in doc.iter(w+"tab"))
    for suffix in ("-preview.pdf", ".pdf"):
        with fitz.open(root / (name + suffix)) as pdf:
            assert len(pdf) == expected
            for i, page in enumerate(pdf):
                assert abs(page.rect.width-595) < 2 and abs(page.rect.height-842) < 2
                assert norm(page.get_text()) == pages[i], (name, suffix, i+1)
            last = pdf[-1]
            sign = last.search_for("例文")[0]
            date = last.search_for("二零二六年十二月二十八日")[0]
            assert sign.x0 > 300 > date.x0 and sign.y0 < date.y0
    print("PASS", name, len(ps), "native paragraphs, page lengths", list(map(len, pages)))
