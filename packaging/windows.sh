#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 build.py
python3 tests/windows-fonts.py dist/LetterAssistant.html
version=$(python3 -c 'import json; print(json.load(open(".codex-plugin/plugin.json"))["version"])')
for option in -DLEGACY -DMODERN; do
  makensis -V2 "-DVER=$version" "$option" -DLAUNCH packaging/windows.nsi
  makensis -V2 "-DVER=$version" "$option" packaging/windows.nsi
done
file dist/*-Setup.exe
