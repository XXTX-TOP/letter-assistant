"""Verify one synthetic photo-letter exported by the unbranded editor.

Supply digests from independent collection, not hashes derived after editing.
For the fixture with two complete OFL faces add --expect-ofl. No font
payloads are allowed by default. This does not test Office rendering.
"""
import argparse
import base64
import io
import json
from pathlib import Path
import sys
import uuid
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile
import zlib

from artwork import ROOT, artwork_hits, digest, read_file, read_terms, references, term_hits
from package_review import ALLOWED, require

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
EMBEDS = {W + name for name in ("embedRegular", "embedBold", "embedItalic", "embedBoldItalic")}


def parts_from(data):
    """Read only bounded, flat OOXML part names; nothing is extracted to disk."""
    with ZipFile(io.BytesIO(data)) as archive:
        items = archive.infolist()
        require(0 < len(items) <= 512 and sum(x.file_size for x in items) <= 96000000,
                "Unexpected fixture size")
        parts = {}
        seen = set()
        for entry in items:
            name = entry.filename
            require(not entry.is_dir() and entry.file_size <= 24000000
                    and name.casefold() not in seen and "\\" not in name
                    and not {"", ".", ".."}.intersection(name.split("/")), "Unexpected part")
            seen.add(name.casefold())
            parts[name] = archive.read(entry)
        return parts


def xml_parts(parts, terms, refs):
    result = {}
    for name, data in parts.items():
        require(not artwork_hits(data, refs), "Reference artwork in export")
        if name.endswith((".xml", ".rels")):
            text = data.decode("utf-8-sig")
            require("<!DOCTYPE" not in text and "<!ENTITY" not in text, "Unexpected fixture XML")
            xml = ET.fromstring(text)
            require(not term_hits(data, terms) and not term_hits("".join(xml.itertext()).encode(), terms),
                    "Local review term in XML")
            if name != "word/document.xml":
                require(next(xml.iter(A + "blip"), None) is None, "Image outside main document")
            result[name] = xml
            if name.endswith(".rels"):
                for rel in xml.iter(REL + "Relationship"):
                    target = rel.get("Target", "")
                    require(rel.get("TargetMode", "Internal") == "Internal" and target
                            and ":" not in target and not target.startswith(("//", "\\")),
                            "External or missing relationship")
        else:
            require(name.startswith(("word/media/", "word/fonts/")), "Unexpected binary part")
    return result


def links(xml, table, kind):
    mapping = {}
    ids = set()
    for link in xml[table].iter(REL + "Relationship"):
        key = link.get("Id")
        require(key and key not in ids, "Duplicate relationship")
        ids.add(key)
        if link.get("Type") == R[1:-1] + "/" + kind:
            mapping[key] = "word/" + link.attrib["Target"]
    return mapping


def font_inventory(parts, xml, expect_ofl):
    files = {n for n in parts if n.startswith("word/fonts/")}
    table = xml.get("word/fontTable.xml")
    found = []
    used = set()
    rels = "word/_rels/fontTable.xml.rels"
    refs = links(xml, rels, "font") if rels in xml else {}
    if table is not None:
        for node in table.iter():
            if node.tag not in EMBEDS:
                continue
            name = refs[node.attrib[R + "id"]]
            require(name in files and name not in used, "Unexpected embedded face reference")
            used.add(name)
            key = uuid.UUID(node.attrib[W + "fontKey"]).bytes[::-1]
            font = parts[name]
            require(len(font) >= 32, "Truncated embedded font")
            plain = bytes(x ^ key[i % 16] for i, x in enumerate(font[:32])) + font[32:]
            found.append(digest(plain))
    require(used == files == set(refs.values()), "Unreferenced or missing font")
    require(sorted(found) == (sorted(ALLOWED.values()) if expect_ofl else []),
            "Font bytes or embedding policy differ")
    return sorted(found)


def draft_groups(draft, refs):
    groups = []
    for block in draft["blocks"]:
        require(block["kind"] == "photo" and block["pics"] and block["caption"],
                "Use captioned photo blocks in this fixture")
        hashes = []
        for pic in block["pics"]:
            prefix, encoded = pic["url"].split(",", 1)
            require(prefix in {"data:image/png;base64", "data:image/jpeg;base64"}, "Missing photo")
            raw = base64.b64decode(encoded, validate=True)
            require(raw and not artwork_hits(raw, refs), "Disallowed draft media")
            hashes.append(digest(raw))
        groups.append((hashes, block["caption"]))
    require(groups, "Missing synthetic photo blocks")
    return groups


def compare_photos(parts, xml, groups):
    media = {name for name in parts if name.startswith("word/media/")}
    links_by_id = links(xml, "word/_rels/document.xml.rels", "image")
    body = xml["word/document.xml"].find(W + "body")
    require(body is not None, "Missing body")
    used = set()
    observed = []
    for i, node in enumerate(body):
        images = list(node.iter(A + "blip"))
        if not images:
            continue
        require(node.tag == W + "p" and i + 1 < len(body) and body[i+1].tag == W + "p",
                "Missing caption paragraph")
        targets = [links_by_id[image.attrib[R + "embed"]] for image in images]
        require(set(targets) <= media, "Invalid image target")
        used.update(targets)
        caption = "".join(t.text or "" for t in body[i+1].iter(W + "t"))
        observed.append(([digest(parts[n]) for n in targets], caption))
    require(observed == groups, "Picture order, original bytes or captions differ")
    require(used == media == set(links_by_id.values()), "Orphan media or image relation")


def check(docx, draft, refs, terms, expect_ofl):
    require(not term_hits(draft, terms) and not artwork_hits(draft, refs), "Draft marker")
    model = json.loads(draft)
    require(not term_hits(json.dumps(model, ensure_ascii=False).encode(), terms), "Draft term")
    groups = draft_groups(model, refs)
    parts = parts_from(docx)
    xml = xml_parts(parts, terms, refs)
    compare_photos(parts, xml, groups)
    fonts = font_inventory(parts, xml, expect_ofl)
    return {"docx_sha256": digest(docx), "draft_sha256": digest(draft), "groups": len(groups),
            "pictures": sum(len(g[0]) for g in groups), "fonts": fonts, "office_rendered": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--docx", type=Path, required=True)
    parser.add_argument("--draft", type=Path, required=True)
    parser.add_argument("--docx-sha256", required=True)
    parser.add_argument("--draft-sha256", required=True)
    parser.add_argument("--reference", type=Path, default=ROOT)
    parser.add_argument("--terms", type=Path)
    parser.add_argument("--expect-ofl", action="store_true")
    args = parser.parse_args()
    try:
        docx, draft = read_file(args.docx), read_file(args.draft)
        require(digest(docx) == args.docx_sha256.lower() and digest(draft) == args.draft_sha256.lower(),
                "Fixture digest mismatch")
        report = check(docx, draft, references(args.reference), read_terms(args.terms), args.expect_ofl)
        print(json.dumps(report, sort_keys=True))
        return 0
    except (ValueError, OSError, KeyError, TypeError, AttributeError, BadZipFile,
            RuntimeError, ET.ParseError, zlib.error) as exc:
        reason = str(exc) if type(exc) is ValueError else type(exc).__name__
        print(json.dumps({"status": "hold", "reason": reason}))
        return 2


if __name__ == "__main__":
    sys.exit(main())
