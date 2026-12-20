"""Reuse a verified local development preview. Release builds still run build.py directly."""

import argparse
import hashlib
import os
import subprocess
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT = Path(__file__).resolve().parents[2]
FILES = (
    "build.py",
    "distribution_fonts.py",
    "packaging/handbook.py",
    "packaging/font_payload.py",
    "packaging/brand.png",
    ".codex-plugin/plugin.json",
    "LICENSE",
)


def digest(path: Path) -> str:
    value = hashlib.sha256()
    with path.open("rb") as src:
        for block in iter(lambda: src.read(1024 * 1024), b""):
            value.update(block)
    return value.hexdigest()


def inputs(root: Path, platform: str) -> str:
    value = hashlib.sha256(f"{platform}/{sys.version}/{sys.platform}".encode())
    paths = [root / name for name in FILES]
    for base in ("src", "fonts"):
        folder = root / base
        if folder.is_symlink() or not folder.is_dir():
            raise ValueError("expected a local source tree")
        paths.extend(sorted(folder.rglob("*")))
    for path in paths:
        if path.is_symlink() or not path.resolve().is_relative_to(root):
            raise ValueError("linked inputs require a clean build")
        value.update(os.fsencode(path.relative_to(root)) + b"\0")
        value.update(b"d" if path.is_dir() else digest(path).encode())
    return value.hexdigest()


def build(root: Path, mac: bool) -> str:
    platform = "macos" if mac else "offline"
    dist = root / "dist"
    page = (dist / "macos" if mac else dist) / "LetterAssistant.html"
    stamp = root / (".preview-" + platform + ".sha256")
    if any(p.is_symlink() for p in (dist, page.parent, page, stamp)):
        raise ValueError("unexpected output link")
    key = inputs(root, platform)
    if stamp.is_file() and page.is_file() and stamp.read_bytes() == f"{key} {digest(page)}".encode():
        return "reused"
    # Fail closed. A failed or interrupted rebuild must not bless an old output.
    stamp.unlink(missing_ok=True)
    subprocess.run([sys.executable, "-EB", "build.py", *(["--macos"] if mac else [])], cwd=root, check=True)
    if key != inputs(root, platform):
        raise ValueError("inputs changed during build")
    result = digest(page)
    with NamedTemporaryFile(dir=root, delete=False) as output:
        output.write(f"{key} {result}".encode())
    os.replace(output.name, stamp)
    return "built"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--macos", action="store_true")
    print(build(ROOT, parser.parse_args().macos))
