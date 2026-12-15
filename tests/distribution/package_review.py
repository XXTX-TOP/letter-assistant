"""Inspect one freshly expanded installer without starting the installer or app.

Run package_review.py --help. Use only an isolated extraction of the package
identified by --expected. A zero exit still requires a trusted extraction
record, native resource enumeration, signature and visual review.
"""
import argparse
import base64
from collections import defaultdict
import json
import os
from pathlib import Path
import plistlib
import re
import stat
import struct
import sys
import zlib

from artwork import ROOT, artwork_hits, digest, read_file, read_terms, references, term_hits

sys.path.insert(0, str(ROOT / "packaging"))
sys.path.insert(0, str(ROOT))
import font_payload
from distribution_fonts import ALLOWED, LICENSES
from release_assets import sha


VENDORS = ("fflate", "sha256", "harfbuzz", "harfbuzzjs")
FONT_EXT = {".ttf", ".otf", ".ttc", ".woff", ".woff2", ".otc", ".odttf", ".dfont", ".eot"}
TEXT_EXT = {".htm", ".html", ".css", ".js", ".mjs", ".json", ".svg", ".xml", ".rtf", ".txt"}
EXCLUDE = {".pfx", ".p12", ".pem", ".key", ".sqlite", ".db", ".log", ".doc", ".docx",
           ".pptx", ".xlsx", ".zip", ".7z", ".pkg", ".msi", ".dmg", ".mobileprovision"}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def regular_tree(root):
    def onerror(exc):
        raise exc

    def check_link(path):
        attrs = getattr(path.lstat(), "st_file_attributes", 0)
        require(not path.is_symlink() and not attrs & stat.FILE_ATTRIBUTE_REPARSE_POINT,
                "Linked input requires separate inspection")

    check_link(root)
    require(root.is_dir(), "Expected an extraction directory")
    inventory = {}
    seen = set()
    for parent, dirs, files in os.walk(root, onerror=onerror, followlinks=False):
        for leaf in dirs + files:
            path = Path(parent) / leaf
            check_link(path)
            key = path.relative_to(root).as_posix()
            require(key.casefold() not in seen, "Case-insensitive path collision")
            seen.add(key.casefold())
            require(len(seen) <= 2500, "Review unexpectedly large extraction separately")
            if leaf in files:
                require(path.is_file(), "Non-regular file")
                inventory[key] = path
    require(inventory, "Empty extraction")
    return dict(sorted(inventory.items()))


def normalized(data):
    return data.decode("utf-8-sig").replace("\r\n", "\n").strip()


def missing_texts(notices, required):
    """Check complete readable text, not the existence of files with familiar names."""
    result = []
    for role, path in required.items():
        text = normalized(read_file(path))
        require(len(text) >= 80, "Incomplete notice reference")
        if not any(text in copy for copy in notices):
            result.append(role)
    return sorted(result)


def font_name(data, allow_ofl):
    require(allow_ofl, "Bundled font in no-font profile")
    actual = digest(data)
    for name, expected in ALLOWED.items():
        if actual == expected:
            return name
    raise ValueError("Unrecognized font bytes")


def compressed_font(path, allow_ofl):
    require(allow_ofl, "Packed font in no-font profile")
    for idx, (name, key) in enumerate(zip(ALLOWED, font_payload.keys()), 101):
        if path.name in (Path(name).stem + ".deflate", f"resource{idx}.bin"):
            font_payload.verify(path, name, key)
            return name
    raise ValueError("Unknown packed font resource")


def embedded_references():
    mask = json.loads(read_file(ROOT / "src/extra.json"))["masks"]
    return {digest(base64.b64decode(mask, validate=True)): "coverage-mask",
             sha(ROOT / "src/vendor/harfbuzz-subset.wasm"): "subset-module"}


def embedded_objects(data, known, allow_ofl):
    """Find large encoded objects even without a data URI or expected filename."""
    result = []
    for hit in re.finditer(rb"[A-Za-z0-9+/]{150,}={0,2}", data):
        token = hit.group()
        require(len(token) <= 32000000, "Encoded object exceeds inspection limit")
        decoded = base64.b64decode(token + b"=" * (-len(token) % 4), validate=True)
        value = digest(decoded)
        if value in ALLOWED.values():
            label = font_name(decoded, allow_ofl)
        else:
            label = known.get(value)
        result.append({"sha256": value, "kind": label or "unreviewed"})
    return result


def check_resources(root, executable, allow_ofl):
    """Compare actual compiled bytes to this build's resource inputs, not just names."""
    require(root is not None and root.is_dir() and not root.is_symlink(),
            "Native build resource directory required")
    inputs = {p.name: p for p in root.glob("resource*.bin")}
    required = {"resource100.bin", "resource113.bin"}
    if allow_ofl:
        required.update(("resource101.bin", "resource102.bin"))
    require(required <= inputs.keys(), "Missing resource inputs")
    for name, path in inputs.items():
        require(re.fullmatch(r"resource[0-9]+\.bin", name), "Unexpected resource name")
        data = read_file(path)
        require(data in executable, "Input resource absent from executable")
        if name in {"resource101.bin", "resource102.bin"}:
            require(data.startswith(b"FDF1"), "Unexpected font container")
            compressed_font(path, allow_ofl)
    return inputs


def review(args):
    require(sha(args.package) == args.expected.lower(), "Review package digest mismatch")
    inventory = regular_tree(args.tree)
    require(all(f.resolve() != args.package.resolve() for f in inventory.values()),
            "Extract to a separate directory")
    by_name = defaultdict(list)
    for path in inventory.values():
        by_name[path.name.casefold()].append(path)

    def one(name):
        found = by_name[name.casefold()]
        require(len(found) == 1, "Missing or duplicated component: " + name)
        return found[0]

    mac = args.kind == "mac"
    native = args.kind == "windows-native"
    isolated = getattr(args, "mac_rc2", False)
    require(mac or not (isolated or getattr(args, "mac_preview", False)),
            "Mac profile requested for a different platform")
    require(not (isolated and args.allow_ofl), "No bundled fonts for this internal profile")
    require(args.package.suffix.lower() in ((".pkg",) if mac else (".msi", ".exe")),
            "Unexpected package type")
    required = {"project": ROOT / "LICENSE"}
    if native:
        exe = one("LetterNative.exe")
        installed = exe.parent
        resources = check_resources(args.resources, read_file(exe), args.allow_ofl)
        for name, path in resources.items():
            rel = "build-input/" + name
            require(rel not in inventory, "Resource evidence name collision")
            inventory[rel] = path
        require(args.quickjs_notice and args.miniz_notice, "Need native dependency originals")
        required.update(quickjs=args.quickjs_notice, miniz=args.miniz_notice)
    else:
        editor = one("LetterAssistant.html")
        require(args.editor_sha256 and sha(editor) == args.editor_sha256.lower(),
                "Reviewed editor digest missing or changed")
        required.update({v: ROOT / "src/vendor" / (v + "-LICENSE.txt") for v in VENDORS})
        installed = editor.parent
        if mac:
            # Help books also carry an Info.plist. Follow the actual application
            # editor, never resolve the first file with a matching basename.
            contents = installed.parent
            require(installed.name == "Resources" and contents.name == "Contents"
                    and contents.parent.suffix == ".app", "Editor outside application resources")
            plist = contents / "Info.plist"
            require(plist in inventory.values(), "Missing application metadata")
            info = plistlib.loads(read_file(plist))
            require(isinstance(info, dict) and args.version
                    and info.get("CFBundleShortVersionString") == args.version, "Bundle version must match")
            launch = "LetterPreview" if args.mac_preview else "LetterAssistant"
            bundle_id = "com.xxtx.letter-assistant" + (".preview" if args.mac_preview else "")
            if isolated:
                launch = "LetterAssistantRC2"
                bundle_id = "com.xxtx.letter-assistant.rc2"
                require(info.get("LetterCandidateVersion") == args.version + "-rc.2",
                        "Missing internal candidate identity")
                require(not by_name["letterpeer"] and not by_name["letterassistant.xml"],
                        "Unexpected integration in isolated application")
            require(info.get("CFBundleExecutable") == launch
                    and info.get("CFBundleIdentifier") == bundle_id
                    and info.get("CFBundlePackageType") == "APPL"
                    and info.get("CFBundleSupportedPlatforms") == ["MacOSX"],
                    "Check app identity and platform")
            require(one(launch) == contents / "MacOS" / launch
                    and one("Letter.icns") == installed / "Letter.icns", "Unexpected app entry")
            if args.mac_preview or isolated:
                require(not by_name["update-ed25519.pub"], "Stable update reference in preview")
            else:
                key = one("update-ed25519.pub")
                require(key.parent == installed and sha(key) == sha(ROOT / "packaging" / key.name),
                        "Changed updater public reference")
        else:
            require(one("LetterAssistant.exe").parent == installed, "Launcher outside editor folder")
    if (mac and not isolated) or native:
        peer = one("LetterPeer" if mac else "LetterPeer.exe")
        require(peer.parent == (installed.parent / "MacOS" if mac else installed),
                "Helper outside application")
        require(args.go_notice, "Need actual build toolchain notice")
        required["go"] = args.go_notice

    for path in required.values():
        require(args.tree.resolve() not in path.resolve().parents,
                "Use independent build source for notices")
    refs = references(args.reference)
    terms = read_terms(args.terms)
    known = embedded_references()
    blocks = []
    entries = {}
    notices = []
    faces = set()
    for rel, path in inventory.items():
        data = read_file(path)
        ext = path.suffix.lower()
        item = entries[rel] = {"sha256": digest(data), "bytes": len(data)}
        hits = artwork_hits(data, refs)
        terms_found = term_hits(data, terms)
        if hits or terms_found:
            item.update(artwork=hits, term_indices=terms_found)
            blocks.append([rel, "restricted artwork or local term"])
        if re.search(rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----", data):
            blocks.append([rel, "secret material"])
        if ext in EXCLUDE:
            blocks.append([rel, "review unexpected data or nested package"])
        if data.startswith(b"FDF1") or ext == ".deflate":
            faces.add(compressed_font(path, args.allow_ofl))
        elif ext in FONT_EXT or data.startswith((b"OTTO", b"ttcf", b"wOFF", b"wOF2", b"\0\1\0\0\0")):
            faces.add(font_name(data, args.allow_ofl))
        if ext in TEXT_EXT or path.name in ("resource100.bin", "resource113.bin"):
            objects = embedded_objects(data, known, args.allow_ofl)
            if objects:
                item["embedded"] = objects
            for obj in objects:
                if obj["kind"] == "unreviewed":
                    blocks.append([rel, "unreviewed encoded object"])
                elif obj["kind"] in ALLOWED:
                    faces.add(obj["kind"])
        if path.parent == installed and (ext in (".txt", ".md")
                                         or path.name.casefold() in ("license", "notice", "copying")):
            text = normalized(data)
            notices.append(text)
            for stated in re.findall(r"(?im)^Offline HTML SHA-256\s+([a-f0-9]{64})", text):
                if native or stated.lower() != args.editor_sha256.lower():
                    blocks.append([rel, "notice names another editor"])
    if faces:
        required.update({f: ROOT / "fonts" / f for f in LICENSES})
    missing = missing_texts(notices, required)
    in_comments = []
    if not native and missing:
        # Presence in source comments is distinct from separate installed copies.
        text = normalized(read_file(editor))
        comments = re.findall(r"<!--(.*?)-->", text, re.DOTALL)
        in_comments = [key for key in missing if any(
            normalized(read_file(required[key])) in comment for comment in comments)]
    require(sha(args.package) == args.expected.lower(), "Package changed during review")
    return {"status": "hold" if missing or blocks else "manual-review",
            "package_sha256": args.expected.lower(), "kind": args.kind, "entries": entries,
            "font_references": sorted(faces), "term_count": len(terms), "blocks": blocks,
            "missing_texts": missing, "in_editor_comments": in_comments,
            "notice_sources": {k: sha(p) for k, p in required.items()}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("mac", "windows-web", "windows-native"))
    parser.add_argument("--tree", type=Path, required=True, help="fresh extraction, not a development checkout")
    parser.add_argument("--package", type=Path, required=True)
    parser.add_argument("--expected", required=True, help="final installer SHA-256 from producer")
    parser.add_argument("--editor-sha256", help="reviewed HTML SHA-256 for Mac or Windows web editor")
    parser.add_argument("--version", help="expected Mac bundle version")
    profile = parser.add_mutually_exclusive_group()
    profile.add_argument("--mac-preview", action="store_true", help="expect preview identity without stable updater")
    profile.add_argument("--mac-rc2", action="store_true", help="expect isolated RC2 identity without bundled fonts or helper")
    parser.add_argument("--resources", type=Path, help="native resourceNNN.bin build directory")
    parser.add_argument("--go-notice", type=Path, help="license from the Go toolchain used for the helper")
    parser.add_argument("--quickjs-notice", type=Path)
    parser.add_argument("--miniz-notice", type=Path)
    parser.add_argument("--reference", type=Path, default=ROOT, help="trusted checkout containing reference artwork")
    parser.add_argument("--terms", type=Path, help="optional local-only term list")
    parser.add_argument("--allow-ofl", action="store_true", help="accept the project's exact two approved faces")
    try:
        result = review(parser.parse_args())
    except (OSError, ValueError, KeyError, plistlib.InvalidFileException, struct.error, zlib.error) as exc:
        reason = str(exc) if type(exc) is ValueError else type(exc).__name__
        print(json.dumps({"status": "incomplete", "reason": reason}))
        return 3
    print(json.dumps(result, indent=2, sort_keys=True))
    return 2 if result["status"] == "hold" else 0


if __name__ == "__main__":
    sys.exit(main())
