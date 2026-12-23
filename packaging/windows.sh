#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 build.py
version=$(python3 -c 'import json; print(json.load(open(".codex-plugin/plugin.json"))["version"])')
makensis -V2 "-DVER=$version" -DLAUNCH packaging/windows.nsi
makensis -V2 "-DVER=$version" packaging/windows.nsi
file "dist/LetterAssistant-$version-Win10-11-Setup.exe"
