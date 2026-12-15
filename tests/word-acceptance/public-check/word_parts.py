"""Read only the main story and page settings of small, synthetic OOXML fixtures.

No Word automation. Text is in document order, including table paragraphs.
No inferred physical page numbers, script execution, or dereferencing links.
"""
import io
import posixpath
import re
import zipfile
from hashlib import sha256
from xml.etree import ElementTree as ET

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
WP = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}"


def insist(ok, message):
    if not ok:
        raise ValueError(message)


def digest(data):
    return sha256(data).hexdigest()


def xml(data):
    insist(not re.search(br"<!DOCTYPE|<!ENTITY", data, re.I), "Unexpected declarations")
    return ET.fromstring(data)


def unpack(data):
    insist(len(data) < 2_000_000, "Only small synthetic DOCX packages")
    with zipfile.ZipFile(io.BytesIO(data)) as doc:
        parts = doc.namelist()
        insist(len(parts) == len(set(parts)) <= 64 and
               sum(x.file_size for x in doc.infolist()) <= 4_000_000, "Unexpected package inventory")
        insist(not any(name.startswith("word/fonts/") or name.endswith(".bin") for name in parts),
               "Unexpected fonts or embedded binary")
        insist(all(posixpath.normpath(name) == name and not name.startswith(("/", ".."))
                   for name in parts), "Unexpected package name")
        return {name: doc.read(name) for name in parts}


def attributes(elem):
    return {} if elem is None else {key.split("}")[-1]: val for key, val in elem.attrib.items()}


def setting(parent, tag):
    node = parent.find(tag)
    return None if node is None else node.get(W+"val", "1")


def toggle(parent, tag):
    return setting(parent, tag) not in (None, "0", "false", "off")


def text(p):
    # Never count paragraph tab stops, deletion history or Word's previous
    # pagination markers as content; keep intentional breaks inside fields.
    pieces = []
    def visit(node):
        if node.tag in (W+"del", W+"pPr", W+"rPr", W+"moveFrom", W+"txbxContent"):
            return
        if node.tag == W+"t":
            pieces.append(node.text or "")
        if node.tag == W+"tab":
            pieces.append("\t")
        if node.tag in (W+"br", W+"cr"):
            pieces.append("\f" if node.get(W+"type") == "page" else "\n")
        for child in node:
            visit(child)
    visit(p)
    return "".join(pieces)


def codes(footer):
    """Read saved field instructions in each OOXML choice, never cached results."""
    fields, stack = [], []
    for item in footer.iter():
        if item.tag == W+"fldChar":
            mode = item.get(W+"fldCharType")
            if mode == "begin":
                stack.append([])
            elif mode == "end":
                insist(stack, "Unpaired field end")
                fields.append("".join(stack.pop()))
        elif item.tag == W+"fldSimple":
            fields.append(item.get(W+"instr", ""))
        elif item.tag == W+"instrText" and stack:
            stack[-1].append(item.text or "")
    insist(not stack, "Unpaired field begin")
    return sorted(set(s.strip().split()[0].upper() for s in fields if s.strip()))


def snapshot(data):
    files = unpack(data)
    document = xml(files["word/document.xml"])
    body = document.find(W+"body")
    insist(body is not None and len(list(body.iter(W+"sectPr"))) == 1,
           "Only the single-section fixtures are supported")
    insist(not any(e.tag in {W+"altChunk", W+"txbxContent", W+"del", W+"ins", W+"moveFrom",
                             W+"moveTo"} for e in body.iter()), "Complex story, keep for manual review")
    rels = xml(files["word/_rels/document.xml.rels"])
    targets = {}
    for row in rels:
        key, dest = row.get("Id"), row.get("Target")
        insist(key and key not in targets and dest and row.get("TargetMode") != "External",
               "Unsupported document relationship")
        path = posixpath.normpath(posixpath.join("word", dest)).lstrip("/")
        insist(path in files, "Missing relationship part")
        targets[key] = (path, row.get("Type", "").split("/")[-1])

    def resolve(key, kind):
        insist(key in targets and targets[key][1] == kind, "Wrong relationship type: " + kind)
        return targets[key][0]

    paragraphs = []
    for i, p in enumerate(body.iter(W+"p"), 1):
        prop = W+"pPr/"
        fonts = sorted({n.get(W+"eastAsia") for n in p.iter(W+"rFonts") if n.get(W+"eastAsia")})
        row = {"index": i, "text": text(p), "style": setting(p, prop+W+"pStyle"),
               "align": setting(p, prop+W+"jc"), "keepNext": toggle(p, prop+W+"keepNext"),
               "keepLines": toggle(p, prop+W+"keepLines"),
               "spacing": attributes(p.find(prop+W+"spacing")), "indent": attributes(p.find(prop+W+"ind")),
               "pageBreakBefore": toggle(p, prop+W+"pageBreakBefore"), "declaredEastAsia": fonts, "pictures": []}
        for drawing in p.iter(W+"drawing"):
            blip = drawing.find(".//"+A+"blip")
            extent = drawing.find(".//"+WP+"extent")
            insist(blip is not None and extent is not None, "Unmeasured drawing")
            source = resolve(blip.get(R+"embed"), "image")
            row["pictures"].append({"part": source, "sha256": digest(files[source]),
                                    "emu": [int(extent.get("cx")), int(extent.get("cy"))],
                                    "floating": drawing.find(WP+"anchor") is not None})
        paragraphs.append(row)
    section = body.find(W+"sectPr")
    insist(section is not None, "Missing final section")
    footers = {}
    for elem in section.findall(W+"footerReference"):
        name = elem.get(W+"type")
        source = resolve(elem.get(R+"id"), "footer")
        footer = xml(files[source])
        insist(name not in footers, "Duplicate footer")
        footers[name] = {"part": source, "fields": codes(footer),
                         "align": sorted({v.get(W+"val") for v in footer.iter(W+"jc")}),
                         "halfPoints": sorted({int(v.get(W+"val")) for v in footer.iter(W+"sz")})}
    return {"schema": "la01-main-story/1", "sha256": digest(data), "partCount": len(files),
            "paragraphs": paragraphs, "tables": len(list(body.iter(W+"tbl"))),
            "page": {"size": attributes(section.find(W+"pgSz")),
                     "margins": attributes(section.find(W+"pgMar")), "footers": footers,
                     "evenAndOdd": toggle(xml(files["word/settings.xml"]), W+"evenAndOddHeaders")}}
