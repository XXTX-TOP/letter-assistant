"""Pack a sorted JSON string of fallback characters, one mask per unique 256-codepoint page.

Regenerate the first index using
git show v1.6.1:src/extra.json | python3 packaging/index_glyphs.py > src/extra.json
The hosted check independently reads the runtime representation and compares the
full original Unicode string digest, including every supplementary-plane character.
"""
from base64 import b64encode
import json
import sys


def encode(chars):
    if not isinstance(chars, str) or not chars or chars != "".join(sorted(set(chars))):
        raise ValueError("Expected a sorted repertoire without duplicates")
    pages = [0] * ((ord(chars[-1]) >> 8) + 1)
    for ch in chars:
        n = ord(ch)
        pages[n >> 8] |= 1 << (n & 255)
    masks = {}
    offsets = bytearray()
    for page in pages:
        # ID 0 means the entire page is absent. One byte is enough for this repertoire.
        offsets.append(masks.setdefault(page, len(masks) + 1) if page else 0)
    for page in masks:
        offsets += page.to_bytes(32, "little")
    return {"pages": len(pages), "masks": b64encode(offsets).decode("ascii")}


if __name__ == "__main__":
    print(json.dumps(encode(json.loads(sys.stdin.buffer.read())), separators=(",", ":")))
