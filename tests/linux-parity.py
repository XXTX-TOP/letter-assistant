"""Require the same generated notice, page content and rendering from both hosted Linux builds."""

import hashlib
import json
import os
import re
import sys
from pathlib import Path
from zipfile import ZipFile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(expr, what):
    if not expr:
        raise ValueError(what)


def pages(folder, count):
    renders = sorted(folder.glob("render-*.png"))
    require({p.name for p in renders} == {f"render-{i}.png" for i in range(1, count + 1)}, "render count")
    images = {}
    for path in renders:
        data = path.read_bytes()
        require(data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) > 256, "PNG")
        images[path.name] = digest(data)
    with ZipFile(folder / "unsigned.ofd") as z:
        names = z.namelist()
        require(len(set(names)) == len(names) and "OFD.xml" in names, "OFD members")
        require(sum(f.file_size for f in z.infolist()) < 128 * 1024 * 1024, "unexpected synthetic size")
        parts = {}
        for member in names:
            data = z.read(member)
            if member == "OFD.xml":
                data, n = re.subn(rb"<ofd:DocID>[0-9a-f]{32}</ofd:DocID>", b"<ofd:DocID/>", data)
                require(n == 1, "one random identifier expected")
            parts[member] = digest(data)
    return {"render": images, "members": parts}


def check(root, arch, sha):
    folder = root / ("linux-evidence-" + arch)
    abi = json.loads((folder / "abi.json").read_text())
    require(abi["arch"] == arch and abi["commit"] == os.environ["GITHUB_SHA"], "wrong ELF receipt")
    require(abi["versions"]["GLIBC"] and not abi["versions"]["GLIBCXX"] and
            not abi["versions"]["CXXABI"] and abi["files"], "unexpected runtime")
    require(all(tuple(map(int, v.split("."))) <= (2, 25) for v in abi["versions"]["GLIBC"]),
            "GLIBC symbol floor moved")
    require("libc6" in abi["providers"], "system provider receipt")
    report = json.loads((folder / "pdf-check.json").read_text())
    bom = json.loads((folder / "sbom.json").read_text())
    app = bom["metadata"]["component"]
    props = {pair["name"]: pair["value"] for pair in app["properties"]}
    require(bom["bomFormat"] == "CycloneDX" and bom["specVersion"] == "1.5", "missing component inventory")
    require(props["letter:arch"] == arch and props["letter:commit"] == sha, "wrong package origin")
    require(re.fullmatch(r"[0-9a-f]{64}", props["letter:editorSHA256"]), "editor digest")
    require("linkage=ok" in (folder / "preflight.txt").read_text().splitlines(), "offline preflight")
    for title in ("notice", "photos"):
        record = report[title]
        require(record["pages"] == len(record["wordGeometrySHA256"]) > 0 and record["embeddedFonts"] > 0, title)
        # PDF producer timestamps / IDs vary. Check the PDF's own digest, compare its layout below.
        require(digest((folder / (title + ".pdf")).read_bytes()) == record.pop("sha256"), "wrong PDF")
    count = report["notice"]["pages"]
    require(report["notice"]["ofdPages"] == count and report["notice"]["titleAndSignature"], "OFD/PDF pages")
    require(len(report["photos"]["photoCaptionPages"]) == 4, "photo count")
    return dict(pages(root / ("ofd-synthetic-" + arch), count), pdf=report, editor=props["letter:editorSHA256"],
                package=app["name"], version=app["version"])


def compare(left, right):
    differences = []
    for section in sorted(set(left) | set(right)):
        a, b = left.get(section), right.get(section)
        if isinstance(a, dict) and isinstance(b, dict):
            for key in sorted(set(a) | set(b)):
                if a.get(key) == b.get(key):
                    continue
                x, y = a.get(key), b.get(key)
                if isinstance(x, dict) and isinstance(y, dict):
                    differences += [f"{section}/{key}/{prop}" for prop in sorted(set(x) | set(y))
                                    if x.get(prop) != y.get(prop)]
                else:
                    differences.append(f"{section}/{key}")
        elif a != b:
            differences.append(section)
    require(not differences, "Linux rendering or layout mismatch: " + ", ".join(differences[:20]))


if __name__ == "__main__":
    evidence = Path(sys.argv[1])
    first, second = (check(evidence, arch, os.environ["GITHUB_SHA"]) for arch in ("amd64", "arm64"))
    compare(first, second)
    result = {"commit":os.environ["GITHUB_SHA"], "arch":["amd64", "arm64"], **first}
    (evidence / "parity.json").write_text(json.dumps(result, sort_keys=True) + "\n")
    print("PASS synthetic OFD entries, page PNGs, PDF page geometry, caption placement, editor",
          len(first["members"]), len(first["render"]), first["editor"])
