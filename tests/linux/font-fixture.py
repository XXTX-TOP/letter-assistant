"""Rename an open-licensed font in a disposable test profile only."""
import sys
from pathlib import Path
from fontTools.ttLib import TTFont

source, target = map(Path, sys.argv[1:3])
family = sys.argv[3] if len(sys.argv) == 4 else "song"
if family not in ("song", "fang"):
    raise ValueError("Unsupported synthetic family")
en, cn = ("FangSong_GB2312", "仿宋_GB2312") if family == "fang" else ("SimSun", "宋体")
target.parent.mkdir(parents=True, exist_ok=True)
with TTFont(source) as face:
    names = face["name"]
    for key in (1, 4, 6, 16):
        names.removeNames(nameID=key)
    names.setName(en, 1, 3, 1, 1033)
    names.setName(cn, 1, 3, 1, 2052)
    names.setName(en, 6, 3, 1, 1033)
    names.setName(en, 4, 3, 1, 1033)
    face.save(target)
