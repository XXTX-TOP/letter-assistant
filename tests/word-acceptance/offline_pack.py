"""Build LA-01's stand-alone evidence reader from *pinned* checker sources.

Only run from the LA-01 development clone. Never replace shared tools or apply
the optional proposal to a checkout. No recorder, installation or network.
"""
import argparse
import base64
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import page_map
from documents import CAPTIONS, MAIN, NUMBER, parts, repack, require, sample, sha
from offline_verify import checked_evidence, files_for, PATCH, VERSIONS

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
INPUTS = (".codex-plugin/plugin.json", "office/offline.html", "src/print-rules.json",
          "src/word-archive.js", "src/docx.js", "src/layout.js", "src/vendor/inflate.js",
          "src/word-sections.js", "src/word-provenance.js", "src/word-difference.js",
          "src/word-audit.js", "src/word-audit-view.js", "src/word-audit.css")


def b64(data):
    return base64.b64encode(data).decode("ascii")


def csp_digest(text):
    return "'sha256-" + b64(hashlib.sha256(text.encode()).digest()) + "'"


def put(root, name, data):
    dest = root / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("xb") as output:
        output.write(data)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=REPO, timeout=20)


def checker(variant, patch):
    ref, path, checksum = VERSIONS[variant]
    # Never execute a script from the optional patch or a different revision.
    require(git("show", ref + ":office/package.py") == (REPO / "office/package.py").read_bytes(),
            "The packaging function has changed")
    sys.path.insert(0, str(REPO))
    try:
        from office import package
    finally:
        sys.path.pop(0)
    require(Path(package.__file__).resolve() == REPO / "office/package.py", "Unexpected packager")
    with tempfile.TemporaryDirectory(prefix="la01-read-") as tmp:
        folder = Path(tmp).resolve()
        for name in INPUTS:
            put(folder, name, git("show", ref + ":" + name))
        if variant == "proposal":
            require(sha(patch) == PATCH, "Unknown proposal")
            target = "tests/layout/word-date.cjs"
            put(folder, target, git("show", ref + ":" + target))
            subprocess.run(["git", "apply", "--no-index", "--whitespace=error", "-"],
                           input=patch, cwd=folder, check=True, timeout=10)
        old = package.ROOT, package.OFFICE, package.VERSION
        try:
            package.ROOT, package.OFFICE = folder, folder / "office"
            package.VERSION = json.loads((folder / INPUTS[0]).read_bytes())["version"]
            data = package.offline_checker(json.loads((folder / "src/print-rules.json").read_bytes()))
        finally:
            package.ROOT, package.OFFICE, package.VERSION = old
        if variant == "proposal":
            data = (data.decode().replace("离线工具　1.6.11", "离线工具　候选增强")
                    .replace("<title>发送前检查 · 文书助手", "<title>发送前检查 · 候选增强").encode())
        require(sha(data) == checksum, "Rebuild mismatch: " + path)
        return data


def negatives(original):
    xml = parts(original)[MAIN].decode()
    first, second = 'r:embed="rId5"', 'r:embed="rId6"'
    require(all(xml.count(s) == 1 for s in (first, second, NUMBER, CAPTIONS[3])), "Wrong test image IDs")
    yield "repeat", repack(original, xml.replace(first, second).encode())
    swapped = re.sub(r'r:embed="rId[56]"', lambda m: second if m[0] == first else first, xml)
    swapped = swapped.replace(NUMBER, NUMBER[:-1]+"8").replace(CAPTIONS[3], "图 4  图注改动测试")
    yield "swapped", repack(original, swapped.encode())


def build(source, target, patch_path):
    patch = patch_path.read_bytes()
    require(sha(patch) == PATCH, "Unknown proposal")
    require(git("rev-parse", "v1.6.11^{commit}").decode().strip() == VERSIONS["tag"][0],
            "Tag drifted")
    target.mkdir(parents=True, exist_ok=False)
    metadata, assets, proofs, allowed = {}, {}, {}, []

    def embed(name, data):
        put(target, name, data)
        assets[name] = {"sha256": sha(data), "data": b64(data)}

    for variant, (commit, name, digest) in VERSIONS.items():
        data = checker(variant, patch)
        embedded, = re.findall(r"<script>(.*?)</script>", data.decode(), re.S)
        allowed.append(csp_digest(embedded))
        embed(name, data)
        metadata[variant] = {"base": commit, "path": name, "sha256": digest,
                             "patchSHA256": PATCH if variant == "proposal" else None}
    put(target, "proposed-only/原稿对比-候选改动.patch", patch)
    put(target, "versions.json", json.dumps(metadata, ensure_ascii=False, indent=2).encode())
    for key in ("one", "four"):
        records = page_map.verify(source, key)
        evidence = checked_evidence(source, key, records)
        proofs[key] = {"ranges": records, "pdf": evidence}
        for file in files_for(key):
            data = (source / file).read_bytes()
            if file.endswith(".docx"):
                embed(file, data)
            else:
                put(target, file, data)
    for label, data in negatives(sample(source, "four", "original")):
        embed("examples/" + label + ".docx", data)
    for name in ("documents.py", "pinned_docx.py", "page_map.py", "offline_verify.py",
                 "pdf_pages.py", "offline_entry.cjs"):
        put(target, "tests/word-acceptance/" + name, (HERE / name).read_bytes())
    put(target, "复跑说明.md", (HERE / "offline.md").read_bytes())
    payload = {"versions": metadata, "assets": assets, "proof": proofs}
    body = json.dumps(payload, ensure_ascii=True, separators=(",", ":")).replace("<", r"\u003c")
    html = (HERE / "offline_review.html").read_text(encoding="utf-8").replace("%%DATA%%", body)
    main, = re.findall(r"<script>(.*?)</script>", html, re.S)
    html = html.replace("%%CSP%%", " ".join([csp_digest(main)] + allowed))
    put(target, "离线核对.html", html.encode())
    print(json.dumps(metadata, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path, help="Reference package with samples and Word evidence")
    parser.add_argument("output", type=Path, help="A new private directory")
    parser.add_argument("proposal", type=Path, help="Previously reviewed external diff")
    args = parser.parse_args()
    build(args.previous.resolve(), args.output, args.proposal)
