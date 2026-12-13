"""Verify a directory produced by the cloud letter skill without needing Office."""
import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile


def verify(folder):
    d = json.loads((folder / "draft.json").read_text(encoding="utf-8"))
    number = "-".join([d["stem"].rstrip("-"), d["numberYear"] or d["date"][:4],
                       (d["numberMonth"] or d["date"][5:7]).zfill(2), d["seq"].zfill(3) if d["seq"] else "___"])
    with ZipFile(folder / "letter.docx") as doc:
        if doc.testzip():
            raise ValueError("DOCX 校验失败")
        for part in doc.namelist():
            if part.endswith((".xml", ".rels")):
                ET.fromstring(doc.read(part))
        text = "".join(ET.fromstring(doc.read("word/document.xml")).itertext())
        for fragment in [number, d["to"].strip().removeprefix("致：").rstrip("：:"), *d["body"].splitlines()]:
            if fragment.strip() not in text:
                raise ValueError("正文或表头与草稿不符")
        if not all(tag in doc.read("word/footer1.xml") for tag in [b" PAGE ", b" NUMPAGES "]):
            raise ValueError("缺失页码")
        if d["embed"] and len([name for name in doc.namelist() if name.endswith(".odttf")]) != 2:
            raise ValueError("内嵌字体数量不符")
        if len([name for name in doc.namelist() if name.startswith("word/media/")]) != 1+sum(len(b["pics"]) for b in d["blocks"]):
            raise ValueError("图片数量不符")
    return number


if __name__ == "__main__":
    print(verify(Path(sys.argv[1])))
