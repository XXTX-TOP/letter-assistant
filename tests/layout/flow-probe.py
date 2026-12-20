"""Hosted calibration only. Never modify either the real exports or the holdout."""
from hashlib import sha256
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED

from analyze import convert_window, read_pdf
from samples import W, body_nodes, letter, one, require, specification, text

# Two independent variables plus their interaction. The explicit OFL family
# is a diagnostic control, not an alias for a proprietary typeface.
CASES = (1, 61, 64, 67)
MODES = ("chained", "free-greeting", "free-body", "free-both")


def copy_for_test(source, dest, draft, mode, alternate):
    with ZipFile(source) as package:
        parts = {k: package.read(k) for k in package.namelist()}
    xml = "word/document.xml"
    doc = ET.fromstring(parts[xml])
    ps = one(doc, "w:body").findall(W+"p")
    body = body_nodes(doc, draft)
    require(len(body) == 1 and text(ps[4]) == draft["to"]+"：", "控制样本结构不符")
    for p, key in ((ps[4], "free-greeting"), (body[0], "free-body")):
        props = one(p, "w:pPr")
        keep = props.find(W+"keepNext")
        if mode in (key, "free-both"):
            if keep is not None:
                props.remove(keep)
        elif keep is None:
            props.insert(0, ET.Element(W+"keepNext"))
    if alternate:
        for node in doc.iter(W+"rFonts"):
            for attr, value in node.items():
                if value == "仿宋_GB2312":
                    node.set(attr, "Letter Fang")
    parts[xml] = ET.tostring(doc, encoding="utf-8", xml_declaration=True)
    with ZipFile(dest, "x", ZIP_DEFLATED) as target:
        for key, data in parts.items():
            target.writestr(key, data)
    return sha256(parts[xml]).hexdigest()


def probe(root, temp):
    records, requests = [], {}
    for num in CASES:
        sid = f"layout-{num:05d}"
        _, group, _, variables = specification(num)
        require(group == "calibration", "禁止用留出集调参")
        draft = letter(variables)
        source = root/"samples"/"originals"/(sid+".docx")
        for face in ("declared", "open"):
            for mode in MODES:
                dest = temp/f"{sid}-{face}-{mode}.docx"
                digest = copy_for_test(source, dest, draft, mode, face == "open")
                requests[dest] = sid, draft, face, mode, digest
    # Only this subprocess tree sees the extra font directory.
    config = ET.Element("fontconfig")
    ET.SubElement(config, "include").text = "/etc/fonts/fonts.conf"
    ET.SubElement(config, "dir").text = str(Path(__file__).resolve().parents[2]/"fonts")
    font_config = temp/"fonts.conf"
    ET.ElementTree(config).write(font_config, encoding="utf-8")
    os.environ["FONTCONFIG_FILE"] = str(font_config)
    target = temp/"pdf"
    convert_window(list(requests), target)
    for dest, (sid, draft, face, mode, digest) in requests.items():
        family = "Letter Fang" if face == "open" else "仿宋_GB2312"
        summary, _, _, rows = read_pdf(target/(dest.stem+".pdf"), draft, dict(font=family, latin=family))
        body = [r for r in rows if r[-2] is not None]
        sign = summary["signature"]
        require(body and not summary["missing"], "控制样本正文或落款无法核对")
        records.append(dict(id=sid, face=face, mode=mode, document=digest, pages=summary["pages"],
                            body=[body[0][1], body[-1][1]], lines=len({r[1:3] for r in body}),
                            closing=sign["closing"][0], date=sign["date"][1], fonts=summary["bodyFonts"]))
    return records


if __name__ == "__main__":
    require(os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted", "仅限托管校准")
    folder = Path(os.environ["RUNNER_TEMP"])/"layout-lab"
    with TemporaryDirectory() as name:
        rows = probe(folder, Path(name))
    with (folder/"flow-probe.json").open("x", encoding="utf-8") as out:
        json.dump(rows, out, ensure_ascii=False, indent=2)
    for row in rows:
        print("FLOW", row["id"], row["face"], row["mode"], row["pages"], *row["body"],
              row["lines"], row["closing"], row["date"], row["fonts"].get("cjk", []))
