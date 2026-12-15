"""Read the two-page synthetic notice. No live Word, WPS or desktop automation."""
import argparse
import json
import logging
import re
import subprocess
import tempfile
from pathlib import Path

from word_parts import digest, insist, snapshot

DRAFT = "5c732e506608db345ed77ccce3cde699902bfbb34db72a5e2ae01cb9a1d52de0"


def read(root, name):
    return json.loads((root / name).read_bytes())


def write(root, name, value):
    with (root / name).open("xb") as stream:
        stream.write(json.dumps(value, ensure_ascii=False, indent=2).encode())


def inspect(root):
    preview = read(root, "preview.json")
    doc = snapshot((root / "notice.docx").read_bytes())
    insist(preview["docxSHA256"] == doc["sha256"]
           and preview["draftSHA256"] == DRAFT == digest((root / "notice.json").read_bytes())
           and preview["previewPDFSHA256"] == digest((root / "notice-preview.pdf").read_bytes()),
           "Mixed evidence")
    data = read(root, "notice.json")
    expected = [data["masthead"], data["number"], data["title"], data["to"]+"：",
                *data["body"].splitlines(), data["closing"], data["issuer"]+"\n2026年12月16日"]
    pages = preview["pages"]
    insist(not preview["warnings"] and len(pages) == 2, "Missing page or unexpected activity")
    paragraphs = doc["paragraphs"]
    insist(expected == [p["text"] for p in paragraphs] ==
           [block["text"] for page in pages for block in page["elements"]], "Paragraph mismatch")
    insist(len(paragraphs) == 23 and all(not p["pictures"] for p in paragraphs)
           and doc["tables"] == 0, "Unexpected content")
    insist(paragraphs[-2]["keepNext"] and paragraphs[-1]["keepLines"]
           and [row["field"] for row in pages[-1]["elements"][-2:]] == ["closing", "issuer"],
           "Signature not kept with closing")
    config = doc["page"]
    margins = config["margins"]
    width, height = (int(config["size"][k]) for k in ("w", "h"))
    body = [width-int(margins["left"])-int(margins["right"]),
            height-int(margins["top"])-int(margins["bottom"])]
    insist((width, height) == (11906, 16838) and body == [8844, 12756], "A4 content geometry")
    insist(config["footers"]["default"]["fields"] == ["PAGE"], "No live PAGE field")
    page_rows, at, detached = [], 0, []
    for index, page in enumerate(pages, 1):
        first, last = at+1, at+len(page["elements"])
        insist(first <= last and page["index"] == index and page["footer"] == f"— {index} —",
               "Unexpected footer or page order")
        insist(all(0 <= row["top"] < row["bottom"] <= page["footerTop"] for row in page["elements"]),
               "Text outside page or on footer")
        at = last
        if at < len(paragraphs) and paragraphs[at-1]["keepNext"]:
            detached.append({"paragraph": at, "page": index, "nextParagraph": at+1, "nextPage": index+1})
        page_rows.append({"number": index, "start": first, "end": last, "footer": page["footer"],
                          "firstText": paragraphs[first-1]["text"], "lastText": paragraphs[last-1]["text"]})
    return doc, page_rows, detached


def extract(root):
    """Inspect the browser PDF independently of the application's page count."""
    import pdfplumber
    logging.getLogger("pdfminer").setLevel(logging.ERROR)
    doc, rows, _ = inspect(root)
    path = root / "notice-preview.pdf"
    def flat(s):
        return re.sub(r"\s+", "", s)
    record = {"source": "Chromium preview PDF only", "docxSHA256": doc["sha256"],
              "pdfSHA256": digest(path.read_bytes()), "pages": []}
    with tempfile.TemporaryDirectory(prefix="la01-public-") as temp, pdfplumber.open(path) as pdf:
        insist(len(pdf.pages) == 2, "Preview PDF is not two pages")
        subprocess.run(["pdftoppm", "-r", "108", "-png", str(path), str(Path(temp)/"page")],
                       timeout=20, check=True)
        for layout, page in zip(rows, pdf.pages):
            index = page.page_number
            letters = doc["paragraphs"][layout["start"]-1:layout["end"]]
            expected = "".join(p["text"] for p in letters) + layout["footer"]
            text = page.extract_text()
            insist(flat(expected) == flat(text), f"Preview PDF text mismatch on page {index}")
            marks = page.search(r"—\s*"+str(index)+r"\s*—")
            insist(len(marks) == 1, "Page number not unique")
            footer = marks[0]
            insist(footer["top"] > page.height*.85 and abs(page.width-595.28) <= 1
                   and abs(page.height-841.89) <= 1, "Page size or footer position")
            center = (footer["x0"] + footer["x1"])/2
            label = "center" if abs(page.width/2-center) <= 2 else "left" if 2*center < page.width else "right"
            name = f"page-{index}.png"
            image = (Path(temp)/name).read_bytes()
            with (root / name).open("xb") as stream:
                stream.write(image)
            record["pages"].append({"page": index, "sizePt": [round(page.width, 2), round(page.height, 2)],
                                    "text": text, "footerAlign": label,
                                    "footerFontPt": sorted({round(c["size"], 2) for c in footer["chars"]}),
                                    "footerBoundsPt": [round(footer[k], 2) for k in ("x0", "top", "x1", "bottom")],
                                    "pngSHA256": digest(image)})
    write(root, "pdf-readback.json", record)


def check(root):
    doc, rows, detached = inspect(root)
    pdf = read(root, "pdf-readback.json")
    insist(pdf["docxSHA256"] == doc["sha256"] and
           pdf["pdfSHA256"] == digest((root/"notice-preview.pdf").read_bytes())
           and len(pdf["pages"]) == len(rows), "Different PDF record")
    delta = []
    for page, row in zip(pdf["pages"], rows):
        index = row["number"]
        expected = "".join(p["text"] for p in doc["paragraphs"][row["start"]-1:row["end"]])+row["footer"]
        insist(page["page"] == index and re.sub(r"\s+", "", page["text"]) == re.sub(r"\s+", "", expected)
               and page["pngSHA256"] == digest((root / f"page-{index}.png").read_bytes()), "Different page")
        expected_align = "right" if index%2 else "left"
        if page["footerAlign"] != expected_align or page["footerFontPt"] != [14]:
            delta.append({"page": index, "align": page["footerAlign"], "expectedAlign": expected_align,
                          "fontPt": page["footerFontPt"], "referencePt": 14})
    return {"case": "notice", "source": "desktop-web-preview", "docxSHA256": doc["sha256"],
            "wordRendered": False, "wpsRendered": False, "addInMounted": False,
            "profile": "official", "status": "review" if delta or detached else "no-recorded-difference",
            "docx": {"parts": doc["partCount"], "paragraphs": len(doc["paragraphs"]),
                     "footer": doc["page"]["footers"], "signatureKeepLines": doc["paragraphs"][-1]["keepLines"]},
            "number": doc["paragraphs"][1]["text"], "recipient": doc["paragraphs"][3]["text"],
            "pages": rows, "signaturePage": [2, 2], "brokenKeepNext": detached, "footerDifferences": delta}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--extract", action="store_true",
                        help="Create a new PDF readback in a fresh capture directory (needs pdfplumber, pdftoppm)")
    parser.add_argument("--strict", action="store_true", help="Exit 2 on a recorded preview discrepancy")
    options = parser.parse_args()
    if options.extract:
        extract(options.root)
    result = check(options.root)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if options.strict and result["status"] == "review":
        raise SystemExit(2)
