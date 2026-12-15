"""Check one previously recorded page pair and the self-contained reader, offline."""
import argparse
import base64
import hashlib
import json
import re
from pathlib import Path

import page_map
from documents import require, sha

BASE = "0867b5ff980c16d70e519787e9dc433287adbb84"
PATCH = "baf8df14ce49ef2eae72d4aa844b1adaffc0b63139368d6c11d472a602ce1faa"
VERSIONS = {
    "tag": ("3b6aeb37dbd5dadf13ebaa0e7dff65bfb929f8f9", "tools/01-tag-v1.6.11.html",
            "05d0dc6dc457cbeb4cf71f755df639475626658063018d43eec5fdff5840d7c2"),
    "candidate": (BASE, "tools/02-candidate-0867b5f.html",
                  "9932f9b0f2d213cdbe06b01e2148dc0447d3c067281501d82b2440d7d5b021f3"),
    "proposal": (BASE, "tools/03-proposal.html",
                 "9f2774613ad9572abfd050913d9d5efeed595e022c63fbe6e85451fb50112f0e"),
}
# Bind the rendered PDFs, the 120 dpi PNGs, the DOCX inputs and both sets of
# Word observations together. A new recording needs its own evidence set.
CAPTURE = {
    "one": "5d1ba18e9020ba3962d1de3b0441f9655e30844d5bd985d2b48bcea2eb54d4a4",
    "four": "bec87622984bc848c392c9afd494fa493f27248c0faf76787a0fe2d9a686a4d4",
}


def files_for(key):
    names = ["word-pdf/" + key + "-evidence.json"]
    for state in ("original", "edited"):
        name = key + "-" + state
        names.extend(["samples/" + name + ".docx", "baseline/" + name + "-word.json",
                      "word-pdf/" + name + ".pdf", "word-pdf/" + name + "-word.json",
                      "pages/" + name + "-1.png"])
        if key == "four":
            names.extend(["baseline/" + name + "-word-shapes.json", "pages/" + name + "-2.png"])
    return sorted(names)


def checked_evidence(root, key, result):
    digest = hashlib.sha256()
    for name in files_for(key):
        path = root / name
        require(not path.is_symlink() and path.stat().st_size < 512000, "Unexpected file: " + name)
        digest.update(name.encode() + b"\0" + hashlib.sha256(path.read_bytes()).digest())
    require(digest.hexdigest() == CAPTURE[key], "Reference evidence changed: " + key)
    evidence = json.loads((root / "word-pdf" / (key + "-evidence.json")).read_bytes())
    require(evidence["case"] == key and evidence["wordVersion"] == "16.115.3"
            and evidence["pdfPages"] == [result["pageCount"]]*2
            and evidence["signaturePages"] == [result["signature"]]*2
            and evidence["captionsByPage"] == result["captionsByPage"]
            and len(evidence["chartRGBSHA256"]) == len(result["imageOffsetsAndPages"])-1,
            "Recorded PDF and page map disagree")
    return evidence


def check(root, key):
    result = page_map.verify(root, key)
    evidence = checked_evidence(root, key, result)
    metadata = json.loads((root / "versions.json").read_bytes())
    html = (root / "离线核对.html").read_text(encoding="utf-8")
    body, = re.findall(r'<script id="data" type="application/json">(.*?)</script>', html, re.S)
    embedded = json.loads(body)
    require(embedded["versions"] == metadata and
            embedded["proof"][key] == {"ranges": result, "pdf": evidence}, "Stale reader")
    require(sha((root / "proposed-only/原稿对比-候选改动.patch").read_bytes()) == PATCH,
            "Wrong proposal")
    expected = {p: digest for _, p, digest in VERSIONS.values()}
    expected.update({"examples/swapped.docx": "fe847e3d7e6301a717855ac2c325092727e7bd6a7d059cdbeb759d40483f3fb7",
                     "examples/repeat.docx": "96824435a3b1fe794e28f210798a758521ed5e87f392365aa6afab52b1a9afbf"})
    for variant, (commit, file, checksum) in VERSIONS.items():
        require(metadata[variant] == {"base": commit, "path": file, "sha256": checksum,
                                      "patchSHA256": PATCH if variant == "proposal" else None}, variant)
    for item in ("one", "four"):
        for part in ("original", "edited"):
            name = "samples/" + item + "-" + part + ".docx"
            expected[name] = sha((root / name).read_bytes())
    require(embedded["assets"].keys() == expected.keys(), "Unexpected embedded file list")
    for name, fingerprint in expected.items():
        data = (root / name).read_bytes()
        item = embedded["assets"][name]
        require(fingerprint == sha(data) == item["sha256"]
                and data == base64.b64decode(item["data"], validate=True), "Different file: " + name)
    return {**result, "wordVersion": evidence["wordVersion"], "recordedPDFPages": evidence["pdfPages"],
            "recordedChangeBounds": evidence["changedPixelsBoundsPerPage"],
            "offlineCheckers": list(VERSIONS), "liveWordSession": False, "addInMounted": False}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("case", choices=("one", "four"))
    args = parser.parse_args()
    print(json.dumps(check(args.root, args.case), ensure_ascii=False, indent=2))
