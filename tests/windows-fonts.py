"""Reject a development editor with embedded fonts before Windows packaging and after install."""
import argparse
from pathlib import Path
import re

parser = argparse.ArgumentParser()
parser.add_argument("editor", type=Path)
parser.add_argument("--installed", choices=("nsis", "arm64"))
args = parser.parse_args()
html = args.editor.read_bytes()
if b"LetterAssistant" not in html and "工作联系函助手".encode() not in html:
    raise SystemExit("Missing offline editor")
# Reject both the bundled TTF build and alternate font formats. A JS reader
# may still know how to parse fonts explicitly provided by a user.
if re.search(rb"data:(?:font/|application/(?:x-)?(?:font|vnd\.ms-fontobject))[^,\s'\"()]*;base64,[A-Za-z0-9+/]{32}", html, re.I):
    raise SystemExit("Unexpected embedded font data in " + args.editor.name)
if re.search(rb"@font-face\s*\{[^}]*\burl\s*\(", html, re.I):
    raise SystemExit("Unexpected font resource in " + args.editor.name)
if args.installed:
    expected = {"LetterAssistant.html", "LetterAssistant.exe"}
    if args.installed == "nsis":
        expected.add("Uninstall.exe")
    actual = {p.name for p in args.editor.parent.iterdir()}
    if actual != expected:
        raise SystemExit(f"Unexpected installation contents: {sorted(actual ^ expected)}")
print("No bundled font resources in", args.editor.name)
