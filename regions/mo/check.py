"""Independent readback of the two synthetic documents. No original documents."""
import json
import sys
import unicodedata
import zipfile
from pathlib import Path
import xml.etree.ElementTree as ET

try:
    import fitz
except ImportError:
    sys.exit("PDF 回讀需要 PyMuPDF / A leitura de PDF requer PyMuPDF")

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
PT = 72 / 25.4


def compact(text):
    return "".join(unicodedata.normalize("NFC", text).split())


def fonts_used(page, faces):
    names = [f[3].split("+")[-1].replace("-", "").lower() for f in page.get_fonts()]
    for face in faces:
        if face.lower().replace(" ", "") not in "".join(names):
            raise ValueError(f"缺字型 / Fonte em falta: {face} ({names})")
    for span in page.get_texttrace():
        if any(gid == 0 for _, gid, *_ in span["chars"]):
            raise ValueError("缺字 / Glifo ausente")


def verify(base, pdf, key):
    spec = json.loads((base / (key + ".json")).read_text(encoding="utf-8"))
    model = spec["model"]
    with zipfile.ZipFile(base / (key + ".docx")) as z:
        assert not z.testzip()
        doc = ET.fromstring(z.read("word/document.xml"))
        assert not any(n.startswith("word/media/") for n in z.namelist())
    size = doc.find(".//" + W + "pgSz")
    assert [size.get(W + i) for i in ("w", "h")] == ["11906", "16838"]
    assert all(n.get(W + "val") == "pt-MO" and n.get(W + "eastAsia") == "zh-MO"
               for n in doc.iter(W + "lang"))
    tables = doc.findall("./" + W + "body/" + W + "tbl")
    with fitz.open(pdf / (key + ".pdf")) as rendered:
        assert len(rendered) == len(tables) == len(model["pages"]) == 2
        body = ["", ""]
        for i, (table, page, data) in enumerate(zip(tables, rendered, model["pages"])):
            assert abs(page.rect.width / PT - 210) < .3 and abs(page.rect.height / PT - 297) < .3
            fonts_used(page, model["fonts"])
            marks = [op["rect"] for op in page.get_drawings()]
            for x, y in data["marks"]:
                assert any(abs(r.x0 / PT - x) < .35 and abs(r.y0 / PT - y) < .35 for r in marks), (x, y)
            expected = []
            chars = [ch for block in page.get_text("rawdict")["blocks"]
                     for line in block.get("lines", []) for span in line["spans"]
                     for ch in span["chars"]]
            for row in data["rows"]:
                for cell in row["cells"]:
                    value = compact("".join(cell["lines"]))
                    expected.append(value)
                    if "lang" in cell:
                        body[cell["lang"]] += value
                    if not value:
                        continue
                    x, y = cell["x"], row["y"]
                    # Compare each cell independently to catch column shifts and clipping.
                    actual = compact("".join(ch["c"] for ch in chars
                        if x <= (ch["bbox"][0]+ch["bbox"][2])/(2*PT) < x+cell["w"]
                        and y <= (ch["bbox"][1]+ch["bbox"][3])/(2*PT) < y+row["h"]))
                    assert value == actual, (key, i+1, x, y, value, actual)
            actual = compact("".join(t.text or "" for t in table.iter(W+"t")))
            assert actual == "".join(expected)
            assert "非官方草稿" in actual and "MINUTANÃOOFICIAL" in actual
            assert ("簽名" in actual) == (i == 1)
            print(key, i+1, "A4", len(actual), "characters", len(data["marks"]), "marks OK")
    for i, text in enumerate(spec["d"]["body"]):
        assert compact(text) in body[i], "Paragraph order or language changed"


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Assertions required")
    for name in ("oficio", "proposta"):
        verify(Path(sys.argv[1]), Path(sys.argv[2]), name)
