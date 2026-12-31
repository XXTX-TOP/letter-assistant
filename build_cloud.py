"""Make a portable plugin from an explicit resource list. No history or drafts."""
import json
from distribution_fonts import check_distribution
check_distribution()
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parent
dist = root / "dist"
dist.mkdir(exist_ok=True)
skill = Path("skills/work-contact-letter")
manifest = Path(".codex-plugin/plugin.json")
version = json.loads((root/manifest).read_text())["version"]
target = dist / f"LetterAssistant-{version}-Dot.zip"
# Do not carry builder timestamps, permissions or paths into either ZIP.
# Match the archive metadata used by office/package.py on all three platforms.
def write_part(archive, name, data):
    part = ZipInfo(Path(name).as_posix(), (2020, 1, 1, 0, 0, 0))
    part.external_attr = 0o100644 << 16
    part.create_system = 3
    archive.writestr(part, data, ZIP_DEFLATED)


with ZipFile(target,"w",ZIP_DEFLATED) as out:
    def include(path, name):
        write_part(out, name, path.read_bytes())
    include(root/manifest, str(manifest))
    include(root/"LICENSE", "LICENSE.txt")
    include(root/"packaging/brand.png","assets/brand.png")
    for name in ("SKILL.md", "agents/openai.yaml", "scripts/render.cjs", "scripts/verify.py", "scripts/plain.py", "scripts/word_template.py", "scripts/preset.cjs", "scripts/quick.py"):
        include(root/skill/name, str(skill/name))
    for name in ("src/engine.cjs", "src/paired-output.cjs", "src/layout.js", "src/print-rules.json", "src/font-library.js", "src/faces.json", "src/marks.js", "src/letter.js", "src/docx.js", "src/song-face.js", "src/logo.jpg", "src/footer.xml",
                 "src/catalog.js", "src/rectification.js", "src/maintenance.js", "src/request.js", "src/daily.js", "src/daily-ledger.js",
                 "src/contract-text.js", "src/contract.js", "src/contract-print.js", "src/resident.js", "src/interview.js", "src/assessment.js", "src/forms.js", "src/forms-layout.js", "src/official-rules.js", "src/government.js", "src/dispatch-notice.js", "src/project.js", "src/template-preset.js", "src/word-fields.json", "src/project-docx.js",
                 "src/assets/contract-service.jpg", "src/assets/contract-job.jpg", "src/assets/contract-watermark.jpg",
                 "src/assets/brand-vectors.json", "src/assets/lift-paper.png",
                 "src/assets/request-brand.jpg", "src/assets/record-brand.png", "src/assets/record-key.png",
                 "src/font-subset.js", "src/vendor/harfbuzz-subset.wasm", "src/vendor/harfbuzzjs-LICENSE.txt",
                 "src/vendor/harfbuzz-LICENSE.txt","src/extra.json", "fonts/LetterFang.ttf", "fonts/Song.ttf", "fonts/Font-notice.txt", "fonts/Noto-OFL.txt", "fonts/Zhuque-OFL.txt"):
        include(root/name, str(skill/"engine"/name))
    # Derive the fallback from the same writer. Ship XML only. The portable font files above are reused.
    with TemporaryDirectory() as tmp:
        fields = dict(subject="TOKEN_SUBJECT", to="TOKEN_TO", body="TOKEN_FIRST\nTOKEN_LAST", closing="TOKEN_CLOSE",
                      date="2000-01-02", seq="001", agent="TOKEN_AGENT", receiver="TOKEN_RECEIVER")
        subprocess.run(["node","-e","require('./src/engine.cjs').render(JSON.parse(process.argv[1]),process.argv[2],{portable:true})",
                        json.dumps(fields),tmp],cwd=root,check=True)
        with ZipFile(Path(tmp)/"letter.docx") as doc, ZipFile(Path(tmp)/"base.zip","w",ZIP_DEFLATED) as base:
            for name in doc.namelist():
                if name.endswith((".xml",".rels")):
                    write_part(base,name,doc.read(name))
        include(Path(tmp)/"base.zip",str(skill/"engine/base.zip"))
print(target)
