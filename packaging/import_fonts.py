"""Import the owner's office fonts without altering or redistributing the originals."""
from hashlib import sha256
from pathlib import Path
import argparse
import json
import os
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
FACES = json.loads((ROOT / "src/faces.json").read_text(encoding="utf-8"))


def library():
    if sys.platform == "darwin":
        support = Path.home() / "Library/Application Support"
    elif sys.platform == "win32":
        support = Path(os.environ["LOCALAPPDATA"])
    else:
        support = Path.home() / ".local/share"
    return support / "com.xxtx.letter-assistant/Fonts.noindex"


def check(p, row):
    if p.is_symlink() or not p.is_file() or p.stat().st_size != row["bytes"]:
        raise ValueError(f"字体路径或大小与已核对版本不符 {row['source']}")
    data = p.read_bytes()
    if sha256(data).hexdigest() != row["sha"]:
        raise ValueError(f"字体校验不符 {row['source']}")
    return data


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("source", type=Path, nargs="?")
    ap.add_argument("--install", action="store_true")
    ap.add_argument("--verify", action="store_true")
    args = ap.parse_args()
    if not args.source and (args.install or not args.verify):
        ap.error("请选择存有原始字体的文件夹")
    os.umask(0o077)
    items = {row["sha"]: row for row in FACES}
    destination = library()
    if args.source:
        for row in items.values():
            check(args.source / row["source"], row)
        print(f"已核对 {len(items)} 个文件，含 {len(FACES)} 个字体版本")
    if args.install:
        if destination.resolve() != destination:
            raise ValueError("字体目录不可为符号链接")
        destination.mkdir(mode=0o700, parents=True, exist_ok=True)
        if sys.platform != "win32" and (destination.stat().st_uid != os.getuid() or destination.stat().st_mode & 0o077):
            raise ValueError("请保持字体目录仅本人可读写")
        for digest, row in items.items():
            target = destination / digest
            if target.exists() or target.is_symlink():
                check(target, row)
                continue
            with tempfile.TemporaryDirectory(dir=destination) as tmp:
                stage = Path(tmp) / "font"
                stage.write_bytes(check(args.source / row["source"], row))
                check(stage, row)
                os.link(stage, target)
    if args.install or args.verify:
        for digest, row in items.items():
            check(destination / digest, row)
        print(f"个人字库复核通过，{len(items)} 个文件逐字节校验一致")


if __name__ == "__main__":
    main()
