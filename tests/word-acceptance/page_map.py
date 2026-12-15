"""Offline cross-check of previously captured Word pages. Never calls Word."""
import argparse
import copy
import json
import re
from pathlib import Path

from documents import CAPTIONS, ISSUE, NUMBER, OLD, NEW, compare, require, sample, sha


def check_map(pages, shapes, span, key, date):
    # Preserve actual breaks inside a token. Separate signature lines are fine.
    n = 1 if key == "one" else 2
    require(len(pages) == n, "page count")
    lines = [[s.strip() for s in re.split(r"[\r\n\v\f\u0007\u2028\u2029]", page) if s.strip()]
             for page in pages]
    numbers = [line for group in lines for line in group if "文件编号" in line]
    require(len(numbers) == 1 and numbers[0] in lines[0]
            and numbers[0].split("\t")[0] == "文件编号:" + NUMBER
            and numbers[0].endswith("发文时间" + ISSUE), "document number or issue")
    require(span == [n, n] and lines[-1][-3:] == ["示例物业管理有限公司", "示例分公司", date]
            and "特此函达。" in lines[-1], "signature")
    expected = [[]] if n == 1 else [CAPTIONS[:2], CAPTIONS[2:]]
    labels = [[text for text in group if text.startswith("图")] for group in lines]
    require(labels == expected, "caption sequence or page")
    require(shapes and shapes[0] == [0, 1] and
            all(shapes[i-1][0] < shapes[i][0] for i in range(1, len(shapes))), "image order")
    caption_pages = [index for index, group in enumerate(labels, 1) for label in group]
    require([p for offset, p in shapes[1:]] == caption_pages, "image and caption on different pages")
    return labels


def load(root, key, state, data):
    name = key + "-" + state
    def read(folder, suffix):
        return json.loads((root / folder / (name + suffix)).read_bytes())
    prior = read("baseline", "-word.json")
    export = read("word-pdf", "-word.json")
    require(prior["sha256"] == sha(data) == export["docxSHA256"] and
            prior["synthetic"] == export["sample"] == name, "wrong sample")
    require(export["pdfSHA256"] == sha((root / "word-pdf" / (name + ".pdf")).read_bytes()),
            "different PDF")
    require(prior["pageCount"] == len(prior["pages"]) == export["wordPages"]
            and prior["version"] == export["version"], "different Word evidence")
    shapes = export["inlineShapeOffsetPages"]
    if key == "four":
        positions = read("baseline", "-word-shapes.json")
        require(positions["sha256"] == prior["sha256"] and positions["pages"] == prior["pages"]
                and positions["inlineShapeOffsetPages"] == shapes, "different Word image ranges")
    return prior["pages"], shapes, export["signStartEndPages"]


def negative(pages, shapes, span):
    # Inject one fault into a copy at a time. No altered document or native
    # evidence is written to disk. Reject for the intended reason, not a checksum.
    result = {}
    def reject(name, why, text=None, images=None, sign=None):
        try:
            check_map(text or pages, images if images is not None else shapes, sign or span, "four", NEW)
        except ValueError as e:
            require(str(e) == why, name + " blocked for wrong reason")
            result[name] = why
        else:
            raise ValueError("Missed fault " + name)
    for separator, label in (("\v", "manual"), ("\r", "paragraph")):
        reject("number-" + label, "document number or issue",
               [pages[0].replace(NUMBER, "LAB-2026-" + separator + "11-007"), pages[1]])
        reject("date-" + label, "signature",
               [pages[0], pages[1].replace(NEW, "2026年12月" + separator + "16日")])
    former, latter = pages
    caption = CAPTIONS[1] + "\r"
    reject("caption-next-page", "caption sequence or page",
           [former.replace(caption, ""), caption + latter])
    moved = copy.deepcopy(shapes)
    moved[3][1] = 1
    reject("third-image-on-first-page", "image and caption on different pages", images=moved)
    reject("missing-image", "image and caption on different pages", images=shapes[:-1])
    reject("reversed-image-order", "image order", images=[shapes[0], shapes[2], shapes[1], *shapes[3:]])
    reject("split-signature", "signature", sign=[2, 3])
    return result


def verify(root, key, faults=False):
    before, after = [sample(root, key, state) for state in ("original", "edited")]
    pair = compare(key, before, after)
    previous = load(root, key, "original", before)
    current = load(root, key, "edited", after)
    check_map(*previous, key, OLD)
    labels = check_map(*current, key, NEW)
    require(previous[1:] == current[1:], "Word image positions or signature moved")
    require([p.replace(OLD, NEW) for p in previous[0]] == current[0], "other page text changed")
    result = {"case": key, "source": "recorded Word ranges and PDF hashes, offline replay",
              "pageCount": len(current[0]), "signature": current[2], "imageOffsetsAndPages": current[1],
              "captionsByPage": labels, "number": pair["number"], "changedParagraph": pair["paragraph"]}
    if faults:
        require(key == "four", "fault injection uses four")
        result["syntheticRejections"] = negative(*current)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("case", choices=("one", "four"))
    parser.add_argument("--faults", action="store_true")
    args = parser.parse_args()
    print(json.dumps(verify(args.root, args.case, args.faults), indent=2, ensure_ascii=False))
