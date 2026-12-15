"""Check one unbranded companion ZIP and its embedded assets, entirely in memory.

Read only an isolated review copy. Exit 2 means hold, 3 means incomplete.
A clean result is still subject to provenance and visual review.
"""
import argparse
from pathlib import Path
import json
import sys
from zipfile import BadZipFile
import zlib

from artwork import ROOT, artwork_hits, digest, read_file, read_terms, references, term_hits
from export_review import parts_from
from package_review import (EXCLUDE, FONT_EXT, LICENSES, TEXT_EXT, embedded_objects, embedded_references,
                            font_name, missing_texts, normalized, require)

ENGINE = "skills/work-contact-letter/engine/"


def members(data, kind):
    items = parts_from(data)
    merged = dict(items)
    if kind == "dot":
        key = ENGINE + "base.zip"
        require(key in items, "Missing engine base")
        del merged[key]
        for name, raw in parts_from(items[key]).items():
            target = key + "!/" + name
            require(target not in items, "Nested member alias")
            merged[target] = raw
    else:
        require("word/engine.js" in items and "Word-Check.html" in items, "Missing engine or checker")
    return merged


def check(data, kind, allow_ofl, refs, terms):
    entries = members(data, kind)
    blocks = []
    notices = []
    fonts = []
    required = {"project": ROOT / "LICENSE"}
    assets = {}
    known = embedded_references()
    for name, item in entries.items():
        ext = Path(name).suffix.lower()
        matches = artwork_hits(item, refs)
        if matches:
            assets[name] = matches
        if term_hits(item, terms):
            blocks.append([name, "local term"])
        if ext in EXCLUDE or item.startswith(b"PK\x03\x04"):
            blocks.append([name, "unexpected attachment or archive"])
        if ext in FONT_EXT or item.startswith((b"OTTO", b"wOFF", b"wOF2", b"ttcf", b"\0\1\0\0\0")):
            fonts.append(font_name(item, allow_ofl and kind == "dot"))
        if ext in TEXT_EXT:
            for obj in embedded_objects(item, known, allow_ofl and kind == "dot"):
                if obj["kind"] == "unreviewed":
                    blocks.append([name, "unreviewed encoded object", obj["sha256"]])
                elif obj["kind"] not in known.values():
                    fonts.append(obj["kind"])
        if ext in (".txt", ".md") or Path(name).name == "LICENSE":
            notices.append(normalized(item))
    if kind == "dot":
        if fonts:
            required.update({name: ROOT / "fonts" / name for name in LICENSES})
        for vendor in ("harfbuzz", "harfbuzzjs"):
            required[vendor] = ROOT / "src/vendor" / (vendor + "-LICENSE.txt")
        wasm = "src/vendor/harfbuzz-subset.wasm"
        if entries.get(ENGINE + wasm) != read_file(ROOT / wasm):
            blocks.append([wasm, "check subset module and notice scope"])
    else:
        required.update(fluent=ROOT / "office/word/Fluent-LICENSE.txt",
                        fflate=ROOT / "src/vendor/fflate-LICENSE.txt")
        icons = {"word/icons/" + p.name: p for p in (ROOT / "office/word/icons").glob("*.png")}
        actual = {name for name in entries if name.startswith("word/icons/")}
        if not icons or icons.keys() != actual or any(entries[name] != read_file(f) for name, f in icons.items()):
            blocks.append(["word/icons", "icons differ from checked-in reference"])
        checker = entries["Word-Check.html"]
        if read_file(ROOT / "src/vendor/inflate.js").strip() in checker:
            if normalized(read_file(required["fflate"])) not in normalized(checker):
                blocks.append(["Word-Check.html", "keep companion license with standalone copy"])
    missing = missing_texts(notices, required)
    return {"sha256": digest(data), "members_scanned": len(entries), "fonts": sorted(fonts),
            "artwork": assets, "blocks": blocks, "missing_texts": missing,
            "status": "hold" if missing or blocks or assets else "manual-review"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("dot", "lab"))
    parser.add_argument("file", type=Path)
    parser.add_argument("--expected", required=True, help="independent package SHA-256")
    parser.add_argument("--terms", type=Path)
    parser.add_argument("--reference", type=Path, default=ROOT)
    parser.add_argument("--allow-ofl", action="store_true", help="Dot only, approved complete faces")
    args = parser.parse_args()
    try:
        data = read_file(args.file)
        require(digest(data) == args.expected.lower(), "Package digest mismatch")
        result = check(data, args.kind, args.allow_ofl, references(args.reference), read_terms(args.terms))
        print(json.dumps(result, sort_keys=True))
        return 2 if result["status"] == "hold" else 0
    except (ValueError, OSError, BadZipFile, RuntimeError, zlib.error) as exc:
        reason = str(exc) if type(exc) is ValueError else type(exc).__name__
        print(json.dumps({"status": "incomplete", "reason": reason}))
        return 3


if __name__ == "__main__":
    sys.exit(main())
