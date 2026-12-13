#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 build.py
for option in -DLEGACY -DMODERN; do
  makensis -V2 "$option" -DLAUNCH packaging/windows.nsi
  makensis -V2 "$option" packaging/windows.nsi
done
file dist/*-Setup.exe
