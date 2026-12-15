"""GitHub-hosted checks for the offline verifier with synthetic letters only.

python3 tests/layout/subset-verify.py [dist/LetterAssistant-<version>-Dot.zip]
"""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED

if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted":
    raise SystemExit("精简嵌字回归仅在 GitHub 托管运行器上执行。")

ROOT = Path(__file__).resolve().parents[2]
SKILL = Path("skills/work-contact-letter")
SCRIPTS = ROOT / SKILL / "scripts"
VERIFIER = SCRIPTS / "verify.py"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
TABLE = "word/fontTable.xml"
SETTINGS = "word/settings.xml"
LINKS = "word/_rels/document.xml.rels"
FONT = "word/fonts/font1.odttf"


def check(output, *, script=VERIFIER, error=None, no_node=False):
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    if no_node:
        env["PATH"] = ""
    proc = subprocess.run([sys.executable, "-I", "-S", "-X", "utf8", str(script), str(output)],
                          cwd=output.parent, env=env, capture_output=True, encoding="utf-8", timeout=90)
    if error is None:
        assert proc.returncode == 0 and "2026-01-007" in proc.stdout, proc.stderr
    else:
        assert proc.returncode and error in proc.stderr and "Traceback" not in proc.stderr, (error, proc.stderr)


def write_case(folder, source, changes, draft=None):
    folder.mkdir()
    (folder/"draft.json").write_bytes(draft or (source/"draft.json").read_bytes())
    with ZipFile(source/"letter.docx") as incoming, ZipFile(folder/"letter.docx", "w", ZIP_DEFLATED) as out:
        assert set(changes) <= set(incoming.namelist())
        for name in incoming.namelist():
            data = incoming.read(name)
            if name in changes:
                assert data != changes[name], name
                data = changes[name]
            out.writestr(name, data)
    return folder


def install_kit(folder):
    """Read only fixed release paths. Never run code from a caller-selected ZIP."""
    target = folder / SKILL
    paths = ["src/print-rules.json", "src/font-subset.js", "src/vendor/harfbuzz-subset.wasm", "fonts/LetterFang.ttf", "fonts/Song.ttf"]
    files = {"scripts/verify.py": VERIFIER.read_bytes(), **{"engine/"+p: (ROOT/p).read_bytes() for p in paths}}
    if len(sys.argv) > 1:
        with ZipFile(sys.argv[1]) as z:
            for relative, original in files.items():
                item = z.read((SKILL / relative).as_posix())
                if relative.endswith((".js", ".py", ".json")):
                    assert item.replace(b"\r\n", b"\n") == original.replace(b"\r\n", b"\n")
                else:
                    assert item == original
                files[relative] = item
    for rel, value in files.items():
        dest = target / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(value)
    return target / "scripts/verify.py", target / "engine"


def main(folder):
    data = dict(subject="测试字体核对", to="示例接收处", org="模拟公司", branch="示例办公室", stem="TEST",
                template="november", date="2026-01-02", seq="007", body="一、核对\n请核对清单与表格。A & B <示例>",
                closing="特此函达。")
    sample = folder / "initial.json"
    sample.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    compact = folder / "subset"
    full = folder / "full"
    for mode in ("subset", "full", "none"):
        out = folder / mode
        subprocess.run(["node", str(SCRIPTS / "render.cjs"), str(sample), str(out), "--fonts="+mode],
                       cwd=folder, check=True, timeout=90)
        check(out, no_node=mode != "subset")
    script, engine = install_kit(folder / "offline")
    check(compact, script=script)
    check(compact, script=script, no_node=True, error="Node.js")
    check(full, script=script, no_node=True)
    with ZipFile(compact/"letter.docx") as z:
        font, table, settings, document = (z.read(path) for path in (FONT, TABLE, SETTINGS, "word/document.xml"))
        links = z.read(LINKS)
        assert table.count(b'w:subsetted="1"') == 2 and settings.count(b"<w:saveSubsetFonts/>") == 1
    with ZipFile(full/"letter.docx") as z:
        original = z.read(FONT)
        assert len(font) < len(original)
    def reject(label, changes, error, source=compact, draft=None):
        check(write_case(folder / label, source, changes, draft), error=error)

    reject("full-corrupt", {FONT: original[:-1] + bytes([original[-1] ^ 1])}, "备用字库与发行版不符", full)
    reject("missing-flag", {SETTINGS: settings.replace(b"<w:saveSubsetFonts/>", b"")}, "精简标记")
    reject("duplicate-flag", {SETTINGS: settings.replace(b"<w:saveSubsetFonts/>", b"<w:saveSubsetFonts/>"*2)}, "开关重复")
    reject("unlinked-table", {LINKS: links.replace(b"fontTable.xml", b"missing.xml")}, "未正确引用")
    reject("unlinked-settings", {LINKS: links.replace(b"settings.xml", b"missing.xml")}, "未正确引用")
    reject("inconsistent", {TABLE: table.replace(b'w:subsetted="1"', b'w:subsetted="0"')}, "精简标记")
    reject("invalid-marker", {TABLE: table.replace(b'w:subsetted="1"', b'w:subsetted="2"')}, "开关无效")
    reject("wrong-alias", {TABLE: table.replace(b'w:val="Letter Fang"', b'w:val="Letter Song"')}, "替代关系")
    reject("changed-xml", {"word/document.xml": document.replace("清".encode(), "倘".encode())}, "字形覆盖",
           draft=(compact/"draft.json").read_bytes().replace("清".encode(), "倘".encode()))

    # The ODTTF wrapper obscures only the first 32 bytes. Change one named
    # table while preserving the package structure and the key.
    entry = next(ET.fromstring(table).iter(W+"embedRegular"))
    key = bytes.fromhex(entry.get(W+"fontKey").strip("{}").replace("-", ""))[::-1]

    def xor(data):
        copy = bytearray(data)
        for j in range(32):
            copy[j] ^= key[j % 16]
        return copy

    face = xor(font)
    offsets = {bytes(face[j:j+4]): int.from_bytes(face[j+8:j+12], "big")
               for j in range(12, 12+16*int.from_bytes(face[4:6], "big"), 16)}
    for bits, label in [(0x100, "禁止精简"), (0x002, "可编辑"), (0x004, "可编辑"), (0x200, "可编辑")]:
        changed = face.copy()
        pos = offsets[b"OS/2"] + 8
        changed[pos:pos+2] = bits.to_bytes(2, "big")
        reject("permission-"+str(bits), {FONT: xor(changed)}, label)
    altered = face.replace("Letter Fang".encode("utf-16-be"), "Letter Fake".encode("utf-16-be"))
    reject("wrong-family", {FONT: xor(altered)}, "字体家族")
    changed = face.copy()
    changed[offsets[b"glyf"] + 12] ^= 1
    reject("bad-subset", {FONT: xor(changed)}, "重建")
    # No private font is needed to test a spurious claim of private identity.
    alias = re.sub('<w:font w:name="仿宋_GB2312">.*?</w:font>', '', table.decode(), count=1)
    alias = alias.replace('w:name="Letter Fang"', 'w:name="仿宋_GB2312"').encode()
    reject("private-identity", {TABLE: alias}, "字体家族")
    reject("private-checksum", {TABLE: alias, FONT: xor(changed)}, "个人字体数据表")

    # Modify only the disposable installation copy, never checkout resources.
    rules = engine / "src/print-rules.json"
    rules.rename(engine / "missing.json")
    check(full, script=script, error="排版规则缺失")
    (engine / "missing.json").rename(rules)
    js = engine / "src/font-subset.js"
    saved = js.read_bytes()
    js.write_bytes(saved + b"\n// unexpected modification\n")
    check(compact, script=script, error="校验程序与发行版不符")
    js.write_bytes(saved)
    wasm = engine / "src/vendor/harfbuzz-subset.wasm"
    saved = wasm.read_bytes()
    wasm.write_bytes(saved[:-1])
    check(compact, script=script, error="离线组件")
    wasm.rename(engine / "missing.wasm")
    check(compact, script=script, error="校验组件缺失")
    check(full, script=script, no_node=True)
    print("Synthetic subset, flags, license bits, glyphs, hashes and isolated kit checks passed")


with TemporaryDirectory() as tmp:
    main(Path(tmp))
