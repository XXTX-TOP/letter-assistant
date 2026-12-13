"""Rebuild Letter Fang from the unmodified OFL upstream TTF. Developer use only.

Use fonttools 4.59.2 and the Zhuque Fangsong v0.212 release, distributed at
https://github.com/TrionesType/zhuque/releases/tag/v0.212 . No personal font
or project document is read to determine the repertoire or the outlines.
"""
from hashlib import sha256
from pathlib import Path
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
path = Path(sys.argv[1])
if sha256(path.read_bytes()).hexdigest() != "558c62730844fe54ba220146ed62f859d4e2880188d92d985f8921c6e3743bc4":
    sys.exit("Please supply ZhuqueFangsong-Regular.ttf from the exact v0.212 release")
font = TTFont(path, recalcTimestamp=False)
bits = font["OS/2"].fsType
if bits != 8:
    sys.exit("Unexpected embedding flags")
# Use the public GB2312 repertoire plus the original non-Han BMP symbols.
gb = {ord(bytes([a,b]).decode("gb2312","ignore") or " ")
      for a in range(161,248) for b in range(161,255)}
symbols = {k for k in font.getBestCmap() if k < 0x3400 or 0xA000 <= k <= 0xFFFF}
opts = subset.Options()
opts.name_IDs = ["*"]
opts.name_languages = ["*"]
opts.recalc_timestamp = False
opts.hinting = False
opts.layout_features = []
sub = subset.Subsetter(options=opts)
sub.populate(unicodes=gb | symbols)
sub.subset(font)
# Retain the original design credit, license, URLs and embedding flags, but
# use a distinct family and PostScript name for the modified distribution.
names = font["name"]
for key, name in {1:"Letter Fang", 2:"Regular", 3:"Letter Fang Regular 0.212.1",
                  4:"Letter Fang Regular", 5:"Version 0.212.1",
                  6:"LetterFang-Regular", 16:"Letter Fang", 17:"Regular"}.items():
    names.removeNames(nameID=key)
    names.setName(name, key, 3, 1, 0x409)
if bits != font["OS/2"].fsType or not names.getDebugName(0) or not names.getDebugName(13):
    sys.exit("Missing license or invalid embedding flags")
result = root/"fonts/LetterFang.ttf"
font.save(result)
print(sha256(result.read_bytes()).hexdigest(), result.name, result.stat().st_size, len(font.getBestCmap()))
