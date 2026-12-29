"""Inspect a synthetic regional sample and its actual PDF. No conversions or network."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET
from zipfile import ZipFile

try:
    import fitz
except ImportError as exc:
    raise SystemExit("缺少 PyMuPDF，無法核對實際頁面。") from exc

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
V = "{urn:schemas-microsoft-com:vml}"
MM = 72 / 25.4


def require(condition, message):
    if not condition:
        raise ValueError(message)


def compact(value):
    return re.sub(r"\s+", "", value)


def paragraphs(element):
    return ["".join("\n" if n.tag == W + "br" else n.text or ""
                    for n in p.iter() if n.tag in (W + "br", W + "t"))
            for p in element.iter(W + "p")]


def docx(path, expected):
    with ZipFile(path) as z:
        require(z.testzip() is None, "ZIP 校驗失敗")
        names = z.namelist()
        require(len(names) == len(set(names)), "重複的 ZIP 路徑")
        require(all(n.endswith((".xml", ".rels")) for n in names), "夾帶非預期字型、印鑑或二進位附件")
        parts = {name: ET.fromstring(z.read(name)) for name in names}
    for name, tree in parts.items():
        if name.endswith(".rels"):
            require(all(r.get("TargetMode") != "External" for r in tree), "外部連結")
        if not name.startswith("word/") or not name.endswith(".xml"):
            continue
        for font in tree.iter(W + "rFonts"):
            require(font.get(W + "eastAsia") == expected["face"], name + " 楷書宣告")
            require(all(font.get(W + k) == "Times New Roman" for k in ("ascii", "hAnsi")), name + " 西文宣告")
        for lang in tree.iter(W + "lang"):
            require(lang.get(W + "eastAsia") == "zh-TW", "文件語言錯誤")
    main = parts["word/document.xml"]
    runs = list(main.iter(W + "r"))
    require(runs and all(r.find("./" + W + "rPr/" + W + "rFonts") is not None and
                         r.find("./" + W + "rPr/" + W + "lang") is not None for r in runs), "正文缺字型或語言")
    items = expected["body"]
    require(paragraphs(main) == [item["text"] for item in items], "正文、順序、轉義或換行不符")
    for i, (p, item) in enumerate(zip(main.iter(W + "p"), items), 1):
        style = p.find(W + "pPr")
        line = style.find(W + "spacing")
        require(line.get(W + "lineRule") == "exact" and int(line.get(W + "line")) == item["line"], f"行距 {i}")
        require((style.find(W + "keepNext") is not None) == item["keep"], f"段落連帶 {i}")
        require({int(s.get(W + "val")) for s in p.iter(W + "sz")} == {2 * item["size"]}, f"字級 {i}")
    section = main.find(".//" + W + "sectPr")
    require(section.find(W + "titlePg") is not None, "首頁未獨立")
    size = section.find(W + "pgSz")
    margin = section.find(W + "pgMar")
    require([size.get(W + x) for x in ("w", "h")] == ["11906", "16838"], "A4")
    require(all(margin.get(W + side) == "1417" for side in ("left", "right", "top", "bottom")), "四邊距")
    rels = {n.get("Id"): n.get("Target") for n in parts["word/_rels/document.xml.rels"]}
    for field, files in [("header", {"first": "header2.xml", "default": "header1.xml"}),
                         ("footer", {"first": "footer1.xml", "default": "footer1.xml"})]:
        refs = section.findall(W + field + "Reference")
        require(len(refs) == 2 and {r.get(W + "type"): rels[r.get(R + "id")] for r in refs} == files,
                field + " 關聯錯誤")
    for n in (1, 2):
        hdr = parts[f"word/header{n}.xml"]
        require(len(list(hdr.iter(V + "line"))) == 4, "缺裝訂虛線")
        require(all(s in paragraphs(hdr) for s in "裝訂線"), "缺裝訂字")
        require(("檔　　號：" + expected["header"][0] in paragraphs(hdr)) == (n == 2), "檔號頁別")
        require(("保存年限：" + expected["header"][1] in paragraphs(hdr)) == (n == 2), "保存年限頁別")
    instr = [x.get(W + "instr") for x in parts["word/footer1.xml"].iter(W + "fldSimple")]
    require(instr == ["PAGE", "NUMPAGES"], "缺動態頁碼")
    return {"paragraphs": len(items), "font": expected["face"], "lang": "zh-TW",
            "runs": len(runs), "external": False, "embeddedFont": False}


def rendered(path, expected, count, preview=False):
    pages, faces = [], Counter()
    ink_count = 0
    with fitz.open(path) as pdf:
        require(len(pdf) == count, "非預期頁數")
        for index, page in enumerate(pdf, 1):
            require(abs(page.rect.width / MM - 210) < .5 and abs(page.rect.height / MM - 297) < .5,
                    "輸出不是直式 A4")
            lines = ["", "", "", ""]
            for run in page.get_texttrace():
                x, y = run["bbox"][:2]
                chars = run["chars"]
                text = "".join(chr(c[0]) for c in chars)
                visible = [c for c in chars if not chr(c[0]).isspace()]
                require(not any(c[1] == 0 or c[0] == 0xfffd for c in visible), f"第{index}頁缺字")
                require(not any(n in run["font"] for n in ("OpenSymbol", "LastResort", "Dingbats")), "替代符號字型")
                faces[run["font"]] += len(visible)
                if visible:
                    require(round(run["size"], 1) in (10, 12, 16, 20), "字級超出規則")
                lines[0 if x < 60 else 1 if y < 60 else 2 if y > 780 else 3] += text
            if not preview:
                guides = [item["rect"] for item in page.get_drawings()
                          if item["rect"].height > 100 and abs(item["rect"].x0 / MM - 15) < .3]
                require(len(guides) == 4, "少於四段裝訂線或偏位")
            # Measure ink, not the advance width of closing punctuation.
            for start, end in [(18 * MM, 22 * MM), (page.rect.width - 22 * MM, page.rect.width)]:
                area = fitz.Rect(start, 60, end, 780)
                pixels = page.get_pixmap(matrix=fitz.Matrix(2, 2), colorspace=fitz.csGRAY, clip=area)
                require(min(pixels.samples) > 235, "版心左右越界")
                ink_count += 1
            binding, header, footer, body = map(compact, lines)
            require(binding == "裝訂線", "裝訂用字")
            require(header == (compact("檔號：%s保存年限：%s" % tuple(expected["header"])) if index == 1 else ""),
                    "檔號或保存年限錯頁")
            require(footer == f"第{index}頁，共{count}頁", "實際頁碼未更新")
            require(body, "意外空白頁")
            pages.append(body)
    require("".join(pages) == compact("".join(i["text"] for i in expected["body"])), "PDF 正文內容或順序不符")
    require(all(k in pages[-1] for k in ("辦法：", "正本：", "副本：")) and
            pages[-1].endswith(compact(expected["body"][-1]["text"])), "署名或分送與最後一段分離")
    if not preview:
        require(any(expected["face"].lower() in s.lower() for s in faces) and
                any("TimesNewRoman" in s for s in faces), "實際字型與指定字型不符")
    return {"pages": len(pages), "bodyNonWhitespace": list(map(len, pages)),
            "glyphs": dict(faces), "checkedInkMargins": ink_count,
            "type3IdentityUnverified": any("T3" in s for s in faces)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("expected", type=Path)
    parser.add_argument("word", type=Path)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--pages", type=int, required=True)
    parser.add_argument("--preview", type=Path)
    args = parser.parse_args()
    expected = json.loads(args.expected.read_text("utf-8"))
    result = {"word": docx(args.word, expected), "render": rendered(args.pdf, expected, args.pages)}
    files = [args.word, args.pdf]
    if args.preview:
        result["preview"] = rendered(args.preview, expected, args.pages, preview=True)
        files.append(args.preview)
    result["sha256"] = {f.name: sha256(f.read_bytes()).hexdigest() for f in files}
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
