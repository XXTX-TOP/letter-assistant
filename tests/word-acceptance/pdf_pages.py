"""Inspect PDFs already exported by Word. No Word, printer or visible windows."""
import argparse
import io
import json
import re
import subprocess
import tempfile
from pathlib import Path

import pdfplumber
from PIL import Image, ImageChops

from documents import CAPTIONS, ISSUE, NEW, NUMBER, OLD, compare, parts, require, sample, sha

DPI = 120


def compact(text):
    return re.sub(r"\s+", "", text)


def chart_pixels(docx):
    media = parts(docx)
    return [sha(Image.open(io.BytesIO(media[n])).convert("RGB").tobytes())
            for n in sorted(media) if n.endswith(".png")]


def inspect(root, key, state, docx):
    name = key + "-" + state
    path = root / "word-pdf" / (name + ".pdf")
    record = json.loads(path.with_name(name + "-word.json").read_bytes())
    require((record["sample"], record["docxSHA256"], record["pdfSHA256"]) ==
            (name, sha(docx), sha(path.read_bytes())), "Word export does not match sample")
    count = 2 if key == "four" else 1
    date = OLD if state == "original" else NEW
    require(record["wordPages"] == count and record["signStartEndPages"] == [count, count],
            "Word signature crossed a page boundary")
    pages, hashes = [], []
    with pdfplumber.open(path) as pdf:
        require(len(pdf.pages) == count, "PDF page count differs from Word")
        for i, page in enumerate(pdf.pages, 1):
            text = compact(page.extract_text())
            require(abs(page.width - 595.28) < 1 and abs(page.height - 841.89) < 1, "Unexpected paper size")
            require(text.endswith(f"第{i}页共{count}页"), "Wrong footer")
            if i == 1:
                require(NUMBER in text and "发文时间"+ISSUE in text, "Missing number or issue date")
            images = sorted((im for im in page.images if im["srcsize"] == (480, 180)),
                            key=lambda im: im["top"])
            captions = CAPTIONS[(i-1)*2:i*2] if key == "four" else []
            require(len(images) == len(captions), "Missing or extra image on a physical page")
            for j, (im, label) in enumerate(zip(images, captions)):
                matches = page.search(r"\s*".join(map(re.escape, compact(label))))
                bottom = images[j+1]["top"] if j+1 < len(images) else page.height
                require(len(matches) == 1 and im["bottom"] <= matches[0]["top"] < bottom,
                        "Caption is missing, duplicated or detached from its image")
                hashes.append(sha(im["stream"].get_data()))
            digits = page.search(date, regex=False)
            if i == count:
                require(len(digits) == 1 and
                        "示例物业管理有限公司示例分公司"+date in text and "特此函达。" in text,
                        "Split or isolated signature")
                char = digits[0]["chars"][-2]
                area = [round(char[k]*DPI/72) for k in ("x0", "top", "x1", "bottom")]
            else:
                require(not digits, "Unexpected date on an earlier page")
                area = None
            pages.append({"page": i, "normalizedText": text, "captions": captions,
                          "lastDayDigitPx": area})
    require(hashes == chart_pixels(docx), "Rendered chart order or image pixels changed")
    return pages, hashes, record


def verify(root, key, pages_dir=None):
    docs = [sample(root, key, s) for s in ("original", "edited")]
    compare(key, *docs)
    before, after = [inspect(root, key, s, d) for s, d in zip(("original", "edited"), docs)]
    require(before[2]["inlineShapeOffsetPages"] == after[2]["inlineShapeOffsetPages"],
            "Word shape changed position")
    require([p for _, p in before[2]["inlineShapeOffsetPages"]] ==
            ([1, 1, 1, 2, 2] if key == "four" else [1]), "Word shape missing or on the wrong page")
    boxes = []
    with tempfile.TemporaryDirectory(prefix="la01-page-") as temp:
        for s in ("original", "edited"):
            name = key + "-" + s
            subprocess.run(["pdftoppm", "-r", str(DPI), "-png", str(root / "word-pdf" / (name + ".pdf")),
                            str(Path(temp)/s)], check=True, timeout=25)
        for a, b in zip(before[0], after[0]):
            i = a["page"]
            require(a["normalizedText"].replace(OLD, NEW) == b["normalizedText"],
                    "Page content changed outside date")
            images = []
            for state in ("original", "edited"):
                paper = Path(temp) / f"{state}-{i}.png"
                images.append(Image.open(paper).convert("RGB"))
                if pages_dir:
                    pages_dir.mkdir(parents=True, exist_ok=True)
                    with (pages_dir / f"{key}-{state}-{i}.png").open("xb") as out:
                        out.write(paper.read_bytes())
            require(images[0].size == images[1].size, "Changed page size")
            box = ImageChops.difference(*images).getbbox()
            area = b["lastDayDigitPx"]
            if area is None:
                require(box is None, "Unrelated page changed")
            else:
                require(box and box[0] >= area[0]-2 and box[1] >= area[1]-2 and
                        box[2] <= area[2]+2 and box[3] <= area[3]+2, "Pixels changed outside day digit")
            boxes.append(box)
    return {"case": key, "evidence": "Word-rendered PDF. No add-in installation.",
            "wordVersion": before[2]["version"], "pdfPages": [len(before[0]), len(after[0])],
            "dpi": DPI, "changedPixelsBoundsPerPage": boxes, "chartRGBSHA256": before[1],
            "signaturePages": [before[2]["signStartEndPages"], after[2]["signStartEndPages"]],
            "captionsByPage": [p["captions"] for p in before[0]]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("case", choices=("one", "four"))
    parser.add_argument("--pages", type=Path, help="Optional fresh directory for review PNGs")
    args = parser.parse_args()
    print(json.dumps(verify(args.root, args.case, args.pages), ensure_ascii=False, indent=2))
