"""Offline fixtures and independent package checks for custom-version.browser.cjs."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZipInfo

X = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
TAG = "合成往来核对表"
ID = "word/" + TAG
ET.register_namespace("", X[1:-1])
ET.register_namespace("w", W[1:-1])


def digest(data):
    return sha256(data).hexdigest()


def paragraphs(data):
    with ZipFile(BytesIO(data)) as doc:
        assert doc.testzip() is None
        body = ET.fromstring(doc.read("word/document.xml")).find(W+"body")
        return ["".join(t.text or "" for t in p.iter(W+"t")) for p in body.iter(W+"p")]


def template(path, order):
    doc = ET.Element(W+"document")
    body = ET.SubElement(doc, W+"body")
    lines = [TAG] + [k+"：{{"+k+"}}" for k in order]
    for line in lines:
        run = ET.SubElement(ET.SubElement(body, W+"p"), W+"r")
        ET.SubElement(run, W+"t").text = line
    ET.SubElement(body, W+"sectPr")
    with ZipFile(path, "x") as z:
        # Fixed timestamps make the source hashes independent of the run date.
        z.writestr(ZipInfo("[Content_Types].xml"), (
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.'
            'wordprocessingml.document.main+xml"/></Types>').encode())
        z.writestr(ZipInfo("_rels/.rels"), (
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
            'relationships/officeDocument" Target="word/document.xml"/></Relationships>').encode())
        z.writestr(ZipInfo("word/document.xml"), ET.tostring(doc, encoding="utf-8", xml_declaration=True))
    assert paragraphs(path.read_bytes()) == lines


def fill(root, n, order, columns, values, version):
    # Reorder the downloaded sheet independently of the new placeholder order.
    name = "xl/worksheets/sheet1.xml"
    with ZipFile(root/f"blank{n}.xlsx") as src, ZipFile(root/f"data{n}.xlsx", "x") as dst:
        assert src.testzip() is None
        notes = ET.fromstring(src.read("xl/worksheets/sheet2.xml")).find(X+"sheetData")
        assert ["".join(c.itertext()) for c in notes[0]] == ["文书模板", TAG, "模板标识", ID, "版本 "+version]
        sheet = ET.fromstring(src.read(name))
        rows = sheet.find(X+"sheetData")
        assert len(rows) == 1 and ["".join(c.itertext()) for c in rows[0]] == ["记录ID", *order]
        rows.clear()
        for line, texts in enumerate((columns, [values[k] for k in columns]), 1):
            row = ET.SubElement(rows, X+"row", r=str(line))
            for col, text in zip("ABCDE", texts):
                cell = ET.SubElement(row, X+"c", r=col+str(line), t="inlineStr")
                ET.SubElement(ET.SubElement(cell, X+"is"), X+"t").text = text
        for part in src.namelist():
            dst.writestr(part, ET.tostring(sheet, encoding="utf-8", xml_declaration=True)
                         if part == name else src.read(part))
    with ZipFile(root/f"data{n}.xlsx") as filled:
        header, row = ET.fromstring(filled.read(name)).find(X+"sheetData")
        assert ["".join(c.itertext()) for c in header] == columns
        assert all(c.get("t") == "inlineStr" for c in row)
        assert dict(zip(columns, ["".join(c.itertext()) for c in row])) == values


def verify(root, n, order, values, version):
    with ZipFile(root/f"out{n}.zip") as z:
        assert z.testzip() is None
        report = json.loads(z.read("生成清单.json"))
        assert report["templateId"] == ID and report["templateVersion"] == version
        assert report["generated"] == {"completed": 1, "failures": 0, "stopped": False}
        row, = report["rows"]
        item, = report["included"]
        assert row["action"] == ("create" if n == 1 else "update") and row["outcome"] == "saved"
        assert row["version"] == item["version"] == n and not row["errors"]
        assert row["recordId"] == item["recordId"] == "00091" and row["docNo"] == values["文号"]
        assert len(z.namelist()) == 3 and row["filename"] == item["word"]
        assert item["word"].endswith(f"-v{n}.docx") and item["draft"] == item["word"][:-5]+".草稿.json"
        doc, raw = z.read(item["word"]), z.read(item["draft"])
        assert digest(doc) == item["wordSha256"] == row["sha256"]
        assert digest(raw) == item["draftSha256"]
        assert paragraphs(doc) == [TAG] + [k+"："+values[k] for k in order]
        draft = json.loads(raw)
        assert draft["format"] == "letter-batch/custom-v1" and draft["templateId"] == ID
        # The draft version is the template fingerprint, not the ledger revision.
        assert draft["version"] == version and draft["recordId"] == "00091" and draft["number"] == values["文号"]
        assert draft["values"]["recordId"] == "00091" and draft["values"]["docNo"] == values["文号"]
        for i, key in enumerate((k for k in order if k != "文号"), 1):
            assert draft["values"][f"slot{i}"] == values[key], key
        return item


def main(task, root, n):
    if not __debug__ or n not in (1, 2):
        raise ValueError("Assertions required; expected revision 1 or 2")
    order = ["收文", "发方", "文号", "金额"] if n == 1 else ["发方", "收文", "文号", "金额"]
    columns = ["记录ID", *order] if n == 1 else ["发方", "金额", "文号", "记录ID", "收文"]
    values = {"记录ID": "00091", "收文": "合成接收组", "发方": "模拟甲组" if n == 1 else "模拟乙组",
              "文号": "CS-2027-0091", "金额": "1024.50"}
    path = root/f"template{n}.docx"
    if task == "make":
        template(path, order)
    version = digest(path.read_bytes())
    if task == "make":
        return dict(tag=TAG, version=version, values=values, columns=columns)
    if task == "fill":
        fill(root, n, order, columns, {**values, "文号": "" if n == 2 else values["文号"]}, version)
    elif task == "check":
        return verify(root, n, order, values, version)
    else:
        raise ValueError(task)


if __name__ == "__main__":
    print(json.dumps(main(sys.argv[1], Path(sys.argv[2]), int(sys.argv[3]))))
