"""Build the Word pane from the desktop renderer. No font files, network services or user data."""
from base64 import b64encode
from pathlib import Path
import json

SRC = Path(__file__).resolve().parents[1] / "src"
FILES = """
layout font-library marks letter rectification maintenance request daily contract-text contract contract-print
resident interview assessment forms forms-layout catalog official-rules government dispatch-notice project project-docx docx
vendor/inflate word-archive word-provenance word-sections word-difference word-audit word-audit-view word-style word-font-report word-forms word-source word-template template-preset issue-drafts issue-editor word-review
""".split()
IMAGES = {
    "logo": "logo.jpg", "request": "assets/request-brand.jpg", "record": "assets/record-brand.png",
    "key": "assets/record-key.png", "service": "assets/contract-service.jpg", "job": "assets/contract-job.jpg",
    "watermark": "assets/contract-watermark.jpg", "backdrop": "assets/lift-paper.png",
}


def build():
    def read(path):
        file = SRC / path
        if file.resolve() != file:
            raise ValueError("Unexpected link in Office resources")
        return file.read_text(encoding="utf8")

    def parsed(path):
        return json.loads(read(path))

    def dump(value):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))

    def image(path):
        data = (SRC / path).read_bytes()
        mime = "png" if path.endswith(".png") else "jpeg"
        return "data:image/" + mime + ";base64," + b64encode(data).decode("ascii")

    assets = {**parsed("assets/brand-vectors.json"), **{k: image(v) for k, v in IMAGES.items()}}
    parts = ["(function(module){", "'use strict';"]
    for name in FILES:
        code = read(name + ".js")
        code = code.replace("'%%PRINT_RULES%%'", "globalThis.letterPrintRules")
        code = code.replace("JSON.parse('%%FACES%%')", dump(parsed("faces.json"))) if name == "font-library" else code
        code = code.replace("'%%WORD_FIELDS%%'", dump(parsed("word-fields.json"))) if name == "word-template" else code
        parts.append(code)
    meta = dump(dict(art=assets, extra=parsed("extra.json"), footerXml=read("footer.xml")))
    parts.append("const createWord=makeDocx(letterTools,{projectWriter:writeProject,..." + meta + "});")
    for script in ("recognize.js", "form-bindings.js", "templates.js"):
        parts.append((Path(__file__).parent / "word" / script).read_text(encoding="utf8"))
    parts.append("})(undefined);")
    return "\n".join(parts).encode("utf8")
