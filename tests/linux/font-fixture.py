"""Rename an open-licensed font in a disposable test profile only."""
import sys
from pathlib import Path
from fontTools.ttLib import TTFont

source, target = map(Path, sys.argv[1:])
target.parent.mkdir(parents=True, exist_ok=True)
with TTFont(source) as face:
    names = face["name"]
    for key in (1, 4, 6, 16):
        names.removeNames(nameID=key)
    names.setName("SimSun", 1, 3, 1, 1033)
    names.setName("宋体", 1, 3, 1, 2052)
    names.setName("SimSun", 6, 3, 1, 1033)
    names.setName("SimSun", 4, 3, 1, 1033)
    face.save(target)
