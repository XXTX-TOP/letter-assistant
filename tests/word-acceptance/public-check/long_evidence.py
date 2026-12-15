"""Compare a synthetic public-area letter, the exported DOCX and the app preview."""
import argparse
import base64
import io
import json
import logging
import re
import subprocess
import tempfile
from pathlib import Path

from notice_evidence import read, write
from word_parts import digest, insist, snapshot

DRAFT = "b751b8c4ce86325b8df656ea32f7098d5fc1787cf9f0066aa9b33167f7ab8dbb"
NUMBER = "LAB-2026-12-018"
SIGN = ["示例物业管理有限公司", "示例分公司", "2026年12月16日"]
LABELS = [f"图 {i}  {name}示意图" for i, name in enumerate(("入口", "中庭", "连廊", "出口"), 1)]


def image_bytes(item):
    return base64.b64decode(item["pics"][0]["url"].split(",", 1)[1], validate=True)


def flat(s):
    return re.sub(r"\s+", "", s)


def inspect(root):
    data = read(root, "long.json")
    preview = read(root, "preview.json")
    doc = snapshot((root / "long.docx").read_bytes())
    insist(not preview["warnings"] and preview["docxSHA256"] == doc["sha256"]
           and preview["draftSHA256"] == DRAFT == digest((root / "long.json").read_bytes())
           and preview["previewPDFSHA256"] == digest((root / "long-preview.pdf").read_bytes()),
           "Mixed export or preview")
    ps = doc["paragraphs"]
    texts = [p["text"] for p in ps]
    insist(doc["tables"] == 1 and len(ps) == 41 and ps[0]["pictures"][0]["part"].endswith(".jpeg"),
           "Unexpected letter template")
    insist(texts[2].split("\t")[0] == "文件编号:"+NUMBER and texts[2].endswith("发文时间2026.12.16")
           and texts[11] == data["to"] and texts[17] == data["to"]+"："
           and texts[16] == "主题："+data["subject"], "Number, date, subject or addressee changed")
    insist(texts[18:30] == data["body"].splitlines(), "Changed body")
    insist(texts[-3:] == [data["closing"], "附件："+data["attachment"], "\n".join(SIGN)]
           and ps[-3]["keepNext"] and ps[-2]["keepNext"] and ps[-1]["keepLines"], "Wrong signature")
    insist(doc["page"]["footers"]["default"]["fields"] == ["NUMPAGES", "PAGE"], "Wrong footer fields")
    images = []
    for j, row in enumerate(ps[1:], 1):
        for pic in row["pictures"]:
            idx = len(images)
            insist(idx < 4 and j == 30+idx*2 and row["keepNext"] and not pic["floating"]
                   and texts[j+1] == LABELS[idx] == data["blocks"][idx]["caption"]
                   and pic["sha256"] == digest(image_bytes(data["blocks"][idx])),
                   "Missing, moved, replaced or detached image")
            images.append({"paragraph": j+1, "captionParagraph": j+2, "caption": texts[j+1],
                           "sha256": pic["sha256"], "sizeEmu": pic["emu"]})
    insist(len(images) == len({i["sha256"] for i in images}) == 4, "Expected distinct images")
    pages = preview["pages"]
    insist(len(pages) == 3 and pages[0]["number"] == NUMBER
           and [p["signature"] for p in pages] == [[], [], SIGN], "Unexpected page map")
    insist("".join(part for p in pages for part in p["body"]) == "".join(texts[18:30]),
           "Preview body mismatch")
    for idx, p in enumerate(pages, 1):
        labels = [[], LABELS[:2], LABELS[2:]][idx-1]
        insist(p["index"] == idx and p["footer"] == f"第 {idx} 页 共 3 页"
               and [c["label"] for c in p["charts"]] == labels, "Chart or footer out of order")
        for chart in p["charts"]:
            insist(0 < chart["image"][0] < chart["image"][1] <= chart["caption"][0]+1
                   and chart["caption"][1] < p["footerTop"], "Bad chart coordinates")
    return data, doc, pages, images


def check_text(txt, block, draft):
    contents = "".join(block["body"])
    if block["index"] == 1:
        contents = draft["to"]+"：" + contents
        insist("文件编号:"+NUMBER in flat(txt) and "发文时间2026.12.16" in flat(txt)
               and "主题："+draft["subject"] in flat(txt), "Missing heading or number")
    for chart in block["charts"]:
        contents += chart["label"]
    if block["index"] == 3:
        contents += draft["closing"]+"附件："+draft["attachment"]+"".join(SIGN)
    tail = flat(contents + block["footer"])
    insist(flat(txt).endswith(tail) and (block["index"] == 1 or flat(txt) == tail),
           "Preview body, chart caption, footer or signature mismatch")


def extract(root):
    import pdfplumber
    from PIL import Image
    logging.getLogger("pdfminer").setLevel(logging.ERROR)
    draft, doc, pages, _ = inspect(root)
    expected = []
    for sample in draft["blocks"]:
        with Image.open(io.BytesIO(image_bytes(sample))) as original:
            expected.append(digest(original.convert("RGB").tobytes()))
    path = root / "long-preview.pdf"
    record = {"source": "Chromium preview PDF only", "docxSHA256": doc["sha256"],
              "pdfSHA256": digest(path.read_bytes()), "expectedRGB": expected, "pages": []}
    with tempfile.TemporaryDirectory(prefix="la01-long-") as temp, pdfplumber.open(path) as pdf:
        insist(len(pdf.pages) == len(pages), "Preview and PDF counts differ")
        subprocess.run(["pdftoppm", "-r", "108", "-png", str(path), str(Path(temp)/"page")],
                       timeout=20, check=True)
        for block, page in zip(pages, pdf.pages):
            index = page.page_number
            text = page.extract_text()
            check_text(text, block, draft)
            positions, colors = [], []
            pictures = sorted((p for p in page.images if p["srcsize"] == (480, 180)), key=lambda p: p["top"])
            insist(len(pictures) == len(block["charts"]), "Wrong number of charts")
            for k, img in enumerate(pictures):
                label = block["charts"][k]["label"]
                positions_found = page.search(r"\s*".join(map(re.escape, flat(label))))
                end = pictures[k+1]["top"] if k+1 < len(pictures) else page.height
                insist(len(positions_found) == 1 and img["bottom"] <= positions_found[0]["top"] < end,
                       "Chart caption detached from image")
                positions.append({"label": label, "imageBottomPt": round(img["bottom"], 2),
                                  "captionTopPt": round(positions_found[0]["top"], 2)})
                colors.append(digest(img["stream"].get_data()))
            name = f"page-{index}.png"
            image = (Path(temp)/name).read_bytes()
            with (root / name).open("xb") as stream:
                stream.write(image)
            record["pages"].append({"page": index, "text": text, "charts": positions,
                                    "rgbSHA256": colors, "pngSHA256": digest(image)})
    insist([sha for p in record["pages"] for sha in p["rgbSHA256"]] == expected,
           "Rendered picture order or pixels changed")
    write(root, "pdf-readback.json", record)


def check(root):
    draft, doc, pages, images = inspect(root)
    pdf = read(root, "pdf-readback.json")
    insist(pdf["docxSHA256"] == doc["sha256"] and len(pdf["pages"]) == len(pages)
           and pdf["pdfSHA256"] == digest((root/"long-preview.pdf").read_bytes()), "Wrong preview evidence")
    rgb = [sha for p in pdf["pages"] for sha in p["rgbSHA256"]]
    insist(len(set(rgb)) == 4 and rgb == pdf["expectedRGB"], "Chart order or pixels changed")
    chart_pages = []
    for page, block in zip(pdf["pages"], pages):
        idx = block["index"]
        check_text(page["text"], block, draft)
        insist(idx == page["page"] and digest((root / f"page-{idx}.png").read_bytes()) == page["pngSHA256"]
               and len(page["rgbSHA256"]) == len(page["charts"])
               and [c["label"] for c in page["charts"]] == [r["label"] for r in block["charts"]]
               and all(c["imageBottomPt"] <= c["captionTopPt"] for c in page["charts"]),
               "Wrong chart or page evidence")
        chart_pages.extend([idx] * len(page["charts"]))
    return {"case": "long", "source": "desktop-web-preview", "docxSHA256": doc["sha256"],
            "wordRendered": False, "wpsRendered": False, "addInMounted": False,
            "docxParts": doc["partCount"], "paragraphs": len(doc["paragraphs"]),
            "bodyCharacters": len(draft["body"].replace("\n", "")), "profile": "company",
            "images": images, "picturePages": chart_pages, "signaturePage": [3, 3], "number": NUMBER,
            "footerText": [p["footer"] for p in pages], "pageCount": len(pages)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--extract", action="store_true", help="Read new PDF once (pdfplumber, Pillow, pdftoppm)")
    options = parser.parse_args()
    if options.extract:
        extract(options.root)
    print(json.dumps(check(options.root), ensure_ascii=False, indent=2))
