"""Create and read back a local ZIP of an already reviewed synthetic test directory."""
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
import argparse
import re
import zipfile

FORBIDDEN = re.compile(rb"(?i)(?:[/\\](?:users|home|private|volumes|root|var[/\\]folders)[/\\]|"
                       rb"PRIVATE KEY-----|github_pat_|gh[porsu]_[a-z0-9]{20,})")
TEXT = {".html", ".json", ".md", ".txt", ".js", ".cjs", ".py", ".sh", ".css", ".xml", ".patch"}


class Links(HTMLParser):
    def __init__(self, root):
        super().__init__()
        self.root = root

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key not in {"src", "href"} or not value or value.startswith(("#", "https://")):
                continue
            target = (self.root / value.split("#")[0]).resolve()
            if not target.is_relative_to(self.root) or not target.is_file():
                raise ValueError(f"Bad {tag} reference")


def seal(folder):
    if not folder.is_dir() or folder.is_symlink():
        raise ValueError("Supply an independent local test folder")
    root = folder.resolve()
    out = root.parent / (root.name + ".zip")
    files = {}
    size = 0
    for path in sorted(root.rglob("*")):
        key = path.relative_to(root).as_posix()
        if path.is_symlink() or any(part.startswith(".") for part in path.relative_to(root).parts):
            raise ValueError("Links and hidden files are excluded")
        if path.is_dir():
            continue
        if not path.is_file() or path.suffix.lower() not in TEXT or re.search(r"[\x00-\x1f\\]", key):
            raise ValueError("Only plain review sources and synthetic text are supported")
        size += path.stat().st_size
        if size > 16 * 1024 * 1024:
            raise ValueError("Review source size limit")
        data = path.read_bytes()
        text = data.decode("utf-8")
        if b"\0" in data or FORBIDDEN.search(data):
            raise ValueError("Check for binary data, private paths or keys")
        if path.suffix.lower() == ".html" and path.parent == root:
            parser = Links(root)
            parser.feed(text)
            parser.close()
        files[key] = data
    if not files:
        raise ValueError("Empty review directory")
    files["SHA256SUMS"] = "".join(
        f"{sha256(data).hexdigest()}  {name}\n" for name, data in files.items()
    ).encode()
    with zipfile.ZipFile(out, "x", compression=zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            item = zipfile.ZipInfo(root.name + "/" + name, (2026, 12, 16, 0, 0, 0))
            item.external_attr = 0o100644 << 16
            archive.writestr(item, data, compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(out) as archive:
        if archive.testzip() is not None or len(archive.namelist()) != len(files):
            raise ValueError("Invalid archive")
        for name, data in files.items():
            if archive.read(root.name + "/" + name) != data:
                raise ValueError("Archive content mismatch")
    return sha256(out.read_bytes()).hexdigest()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    print(seal(parser.parse_args().source))
