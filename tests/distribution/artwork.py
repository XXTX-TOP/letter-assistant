"""Detect reference artwork in a distribution payload without running its code.

Use a trusted reference checkout that still contains the original assets.
Only identifiers and digests are reported. Absence of a match cannot rule
out transformed images or establish that an asset is licensed.
"""
import argparse
import base64
import hashlib
import html
import json
from pathlib import Path
import re
import sys
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[2]
MAX_BYTES = 96 * 1024 * 1024
BITMAPS = (
    "logo.jpg", "assets/record-brand.png", "assets/record-key.png",
    "assets/contract-job.jpg", "assets/contract-service.jpg",
    "assets/contract-watermark.jpg", "assets/lift-paper.png", "assets/request-brand.jpg",
)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_file(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > MAX_BYTES:
        raise ValueError("Expected a bounded regular file")
    data = path.read_bytes()
    if not data or len(data) > MAX_BYTES:
        raise ValueError("Empty or oversized input")
    return data


def references(root):
    src = root / "src"
    items = {f"R{i:03}": read_file(src / name) for i, name in enumerate(BITMAPS, 1)}
    items["R009"] = read_file(src / "assets/brand-vectors.json")
    vectors = json.loads(items["R009"])
    keys = ("gold", "seal", "color", "paper")
    if not isinstance(vectors, dict) or set(vectors) != set(keys):
        raise ValueError("Reconcile vector reference set")
    for i, name in enumerate(keys, 10):
        text = vectors[name]
        if not isinstance(text, str) or "<svg" not in text:
            raise ValueError("Missing SVG reference")
        items[f"R{i:03}"] = text.encode()
    return items


def probes(data):
    if not data:
        raise ValueError("Empty reference")
    yield "raw", data
    yield "base64", base64.b64encode(data).rstrip(b"=")
    if b"<svg" in data[:256]:
        text = data.decode()
        yield "json", json.dumps(text, ensure_ascii=False)[1:-1].encode()
        yield "escaped", html.escape(text).encode()
        yield "uri", quote(text, safe="").encode()
        # A cropped path is a lead for manual review, not a full image match.
        paths = re.findall(rb'\bd="([^"]{180,})"', data)
        if paths:
            yield "geometry-fragment", max(paths, key=len)[:180]


def artwork_hits(data, refs):
    hits = {}
    for name, value in refs.items():
        kinds = [kind for kind, pattern in probes(value) if pattern in data]
        if kinds:
            hits[name] = kinds
    return hits


def term_hits(data, terms):
    """Local review terms never appear in machine-readable output."""
    return [i for i, word in enumerate(terms, 1)
            if any(word.encode(enc) in data for enc in ("utf-8", "utf-16le", "utf-16be"))]


def read_terms(path):
    if path is None:
        return []
    words = [w.strip() for w in read_file(path).decode("utf-8-sig").splitlines() if w.strip()]
    if not words or len(words) > 256:
        raise ValueError("Supply 1-256 nonempty local review terms")
    return words


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path, help="one synthetic output, HTML or unpacked resource")
    parser.add_argument("--reference", type=Path, default=ROOT)
    parser.add_argument("--terms", type=Path, help="optional local UTF-8 file, one term per line")
    parser.add_argument("--expected", required=True, help="independently recorded SHA-256")
    args = parser.parse_args()
    try:
        data = read_file(args.file)
        actual = digest(data)
        if actual != args.expected.lower():
            raise ValueError("Digest mismatch")
        refs = references(args.reference)
        hits = artwork_hits(data, refs)
        terms = read_terms(args.terms)
        indices = term_hits(data, terms)
        print(json.dumps({"sha256": actual, "references": len(refs), "artwork": hits,
                          "term_count": len(terms), "term_indices": indices,
                          "status": "hold" if hits or indices else "manual-review"}))
        return 2 if hits or indices else 0
    except (OSError, ValueError) as exc:
        print(json.dumps({"status": "incomplete", "error": type(exc).__name__}))
        return 3


if __name__ == "__main__":
    sys.exit(main())
