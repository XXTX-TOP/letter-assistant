"""Create only a blue TEST rectangle. Never use an actual emblem fixture."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(sys.argv[1])
if sys.argv[2:] == ["--fixture"]:
    root.mkdir()
    image = Image.new("RGB", (200, 197), "#1555aa")
    ImageDraw.Draw(image).text((100, 98), "TEST", fill="white", anchor="mm", font=ImageFont.load_default(size=48))
    image.save(root / "test.gif")
    sys.exit()

import json
import zipfile
from xml.etree import ElementTree as ET
import fitz

w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
def norm(s):
    return "".join(s.split())

for name, count in (("official", 2), ("vertical", 1)):
    with zipfile.ZipFile(root / (name + ".docx")) as z:
        assert not z.testzip()
        assert z.read("word/media/image1.gif") == (root / "test.gif").read_bytes()
        assert b'image/gif' in z.read("[Content_Types].xml")
        assert b'media/image1.gif' in z.read("word/_rels/header1.xml.rels")
        assert not any(s.startswith("word/fonts/") for s in z.namelist())
        for item in z.namelist():
            if not item.endswith(".gif"):
                ET.fromstring(z.read(item))
        doc = ET.fromstring(z.read("word/document.xml"))
        header = ET.fromstring(z.read("word/header1.xml"))
        assert doc.find(f".//{w}headerReference").get(w+"type") == "first"
        assert doc.find(f".//{w}titlePg") is not None
        direction = doc.find(f".//{w}textDirection")
        assert direction.get(w+"val") == "tbRl" if name == "vertical" else direction is None
        for part in (header, doc):
            for run in part.iter(w+"rFonts"):
                assert run.get(w+"eastAsia") == "PingFang HK" and run.get(w+"ascii") == "Times New Roman"
        expected = norm("".join(t.text or "" for t in doc.iter(w+"t")))
        expected_head = norm("".join(t.text or "" for t in header.iter(w+"t")))
    readings = []
    for suffix in ("-preview.pdf", ".pdf"):
        with fitz.open(root / (name+suffix)) as pdf:
            assert len(pdf) == count
            bodies = []
            for i, page in enumerate(pdf):
                images = page.get_image_info()
                assert len(images) == int(i == 0)
                if not i:
                    rect = fitz.Rect(images[0]["bbox"])
                    assert abs(rect.width/rect.height - 200/197) < .002
                    assert abs(rect.x0 + rect.x1 - page.rect.width) < 1
                    assert abs(rect.width-48) < .25 and abs(rect.y0-63.5) < 1, rect
                    assert norm(page.get_text(clip=fitz.Rect(0,0,596,200))) == expected_head
                    fonts = {row[3].split("+")[-1] for row in page.get_fonts()}
                    assert any('TimesNewRoman' in f for f in fonts), fonts
                    if suffix == '-preview.pdf' and any(f[2] == 'Type3' and not f[3] for f in page.get_fonts()):
                        # Chromium outlines some CJK faces without names. Verify the actual rendering
                        # font through the layout engine as well as checking extracted text.
                        faces = json.loads((root / (name+'.fonts.json')).read_text(encoding='utf8'))
                        assert any(f.startswith('PingFangHK') for f in faces)
                    else:
                        assert any('PingFangHK' in f.replace('-', '') for f in fonts), fonts
                    if name == "vertical":
                        assert page.search_for('參')[0].x0 > page.search_for('日')[-1].x0
                        assert min(r.y0 for r in page.search_for("二")) < 225
                        assert "HK-01" in norm(page.get_text())
                bodies.append(norm(page.get_text(clip=fitz.Rect(0,200,596,843))))
            assert "".join(bodies) == expected
            readings.append(bodies)
            print("PASS", name+suffix, list(map(len,bodies)), "first image", [round(v,2) for v in rect])
    assert readings[0] == readings[1]
