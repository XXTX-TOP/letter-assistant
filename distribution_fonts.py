"""Explicitly restrict all distributable assets to two licensed OFL fonts."""
from hashlib import sha256
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parent
ALLOWED = {
    "LetterFang.ttf": "f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e",
    "Song.ttf": "bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef",
}
LICENSES = ("Noto-OFL.txt", "Zhuque-OFL.txt", "Font-notice.txt")


def check_distribution(folder=ROOT / "fonts"):
    private = {row["sha"] for row in json.loads((ROOT / "src/faces.json").read_text(encoding="utf-8"))}
    if folder.is_symlink() or {p.name for p in folder.iterdir() if p.name != ".DS_Store"} != set(ALLOWED) | set(LICENSES):
        raise ValueError("发行目录只允许两种开源字库和对应的授权文件")
    for name, wanted in ALLOWED.items():
        path = folder / name
        if path.is_symlink() or not path.is_file() or sha256(path.read_bytes()).hexdigest() != wanted or wanted in private:
            raise ValueError("不能发布未经核验的字库 " + name)
    for name in LICENSES:
        path = folder / name
        if path.is_symlink() or not path.is_file() or "SIL OPEN FONT LICENSE" not in path.read_text(encoding="utf-8").upper():
            raise ValueError("缺少授权说明 " + name)
    print("Verified two bundled OFL font digests. No match among the 14 private inputs.")


if __name__ == "__main__":
    check_distribution()
