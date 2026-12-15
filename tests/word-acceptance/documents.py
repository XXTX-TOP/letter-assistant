"""Read, save or compare one synthetic test pair. Never launch an Office app."""
import argparse
import hashlib
import io
import json
import posixpath
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from pinned_docx import checked_sample

MAIN = "word/document.xml"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
OLD, NEW = "2026年12月15日", "2026年12月16日"
NUMBER, ISSUE = "LAB-2026-11-007", "2026.12.2"
CAPTIONS = ["图 %d  %s示意图" % (i, label)
            for i, label in enumerate(("入口", "中庭", "连廊", "出口"), 1)]


def require(ok, why):
    if not ok:
        raise ValueError(why)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def parts(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = z.namelist()
        require(len(names) == len(set(names)) and len(names) < 128
                and sum(n.file_size for n in z.infolist()) < 16_000_000, "Unexpected DOCX package")
        return {name: z.read(name) for name in names}


def read(parts):
    doc = ET.fromstring(parts[MAIN])
    rels = ET.fromstring(parts["word/_rels/document.xml.rels"])
    refs = {r.attrib["Id"]: posixpath.normpath(posixpath.join("word", r.attrib["Target"])).lstrip("/")
            for r in rels if r.get("TargetMode") != "External"}
    ps = list(doc.iter(W + "p"))
    texts = ["".join(t.text or "" for t in p.iter(W + "t")) for p in ps]
    images = []
    for i, p in enumerate(ps):
        for drawing in p.iter(W + "drawing"):
            target = refs[drawing.find(".//{*}blip").attrib[R + "embed"]]
            size = drawing.find(".//{*}extent")
            images.append({"paragraph": i+1, "sha256": sha(parts[target]),
                           "emu": [size.attrib["cx"], size.attrib["cy"]],
                           "caption": texts[i+1] if i else "logo"})
    return texts, images


def compare(key, before, after):
    a, b = parts(before), parts(after)
    text, images = read(a)
    other, changed = read(b)
    require(len(images) == (5 if key == "four" else 1) and images == changed,
            "Image bytes, order, size, anchor or caption changed")
    require([i["caption"] for i in images[1:]] == (CAPTIONS if key == "four" else []),
            "Wrong reference captions")
    require(all(token in text[2] and token in other[2] for token in (NUMBER, "发文时间" + ISSUE)),
            "Number or issue date changed")
    require(text[-1].endswith(OLD) and other == text[:-1] + [text[-1][:-len(OLD)] + NEW],
            "Unexpected text change")
    require(a.keys() == b.keys() and {n for n in a if a[n] != b[n]} == {MAIN},
            "Other DOCX parts changed")
    source = ET.canonicalize(a[MAIN])
    require(source.count(OLD) == 1 and source.replace(OLD, NEW) == ET.canonicalize(b[MAIN]),
            "Additional formatting, structure or text changes")
    return {"case": key, "number": NUMBER, "issue": ISSUE, "paragraph": len(text),
            "from": OLD, "to": NEW, "unchangedParts": len(a)-1, "images": images,
            "beforeSHA256": sha(before), "afterSHA256": sha(after)}


def sample(root, key, state):
    name = key + "-" + state
    return checked_sample(name, root / "samples" / (name + ".docx"))


def repack(original, xml):
    # DOM serializers can reorder xmlns declarations. Preserve the original
    # declaration order *only* for an identical set. Never replace the body.
    header = parts(original)[MAIN].split(b"<w:body>", 1)[0]
    actual, sep, body = xml.partition(b"<w:body>")
    def declarations(value):
        prefix, start, attrs = value.partition(b"<w:document ")
        require(start and re.fullmatch(rb'xmlns:\w+="[^"]+"(?: xmlns:\w+="[^"]+")*>', attrs),
                "Unexpected document attributes")
        return prefix, sorted(attrs[:-1].split())
    require(sep and declarations(header) == declarations(actual), "Namespace declarations changed")
    xml = header + sep + body
    stream = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(original)) as src, zipfile.ZipFile(stream, "w") as dest:
        for item in src.infolist():
            payload = xml if item.filename == MAIN else src.read(item)
            dest.writestr(item, payload)
    return stream.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("case", choices=("one", "four"))
    parser.add_argument("action", choices=("xml", "save", "reopen", "compare"))
    parser.add_argument("copy", type=Path, nargs="?")
    args = parser.parse_args()
    original = sample(args.root, args.case, "original")
    if args.action == "xml":
        sys.stdout.buffer.write(parts(original)[MAIN])
    elif args.action == "save":
        edited = repack(original, sys.stdin.buffer.read())
        record = compare(args.case, original, edited)
        # The reopened sample and the actual Word PDF reference must match
        # across *all* parts, not just the main document text.
        require(parts(edited) == parts(sample(args.root, args.case, "edited")),
                "Saved output differs from the Word-rendered reference")
        with args.copy.open("xb") as out:
            out.write(edited)
        print(json.dumps(record, ensure_ascii=False))
    elif args.action == "reopen":
        data = checked_sample(args.case + "-edited", args.copy)
        sys.stdout.buffer.write(parts(data)[MAIN])
    else:
        candidate = args.copy.read_bytes() if args.copy else sample(args.root, args.case, "edited")
        print(json.dumps(compare(args.case, original, candidate), indent=2, ensure_ascii=False))
