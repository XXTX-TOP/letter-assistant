"""Fill the actual exported workbook without installing an Office runtime. Validate every output."""
from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED

X = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
ET.register_namespace("", X[1:-1])


def column(k):
    s = ""
    while k:
        k, n = divmod(k-1, 26)
        s = chr(65+n)+s
    return s


def make(root, size, edit):
    source = root / "blank.xlsx"
    with ZipFile(source) as src, ZipFile(root / (edit+".xlsx"), "w", ZIP_DEFLATED) as dst:
        for name in src.namelist():
            data = src.read(name)
            if name == "xl/worksheets/sheet1.xml":
                sheet = ET.fromstring(data)
                rows = sheet.find(X+"sheetData")
                assert len(rows) == 1
                headers = ["".join(c.itertext()) for c in rows[0]]
                assert "记录ID" in headers and "正文" in headers
                numbers = range(1, size+1)
                if edit != "initial":
                    headers = headers[::-1]
                    rows.clear()
                    numbers = reversed(numbers)
                for i in ([0] if edit != "initial" else []) + list(numbers):
                    if edit == "missing" and i == 1:
                        continue
                    key = str(i).zfill(7)
                    topic = "关于复核模拟设备"+key+"的函"
                    if size == 100:
                        topic = "关于复核模拟设备"+key+"的通知"
                    field = {
                        "记录ID": key, "文号": "", "发文日期": "2026-12-31", "成文日期": "2026-12-31",
                        "正文": ("复核" if edit == "edited" and i == size else "核实")+"模拟设备 "+key+"，金额 12.30 元。",
                        "主题": topic, "标题": topic, "主送对象": "业务组", "收文单位": "业务组",
                        "发文单位": "示例服务站", "署名单位": "示例服务站", "紧急程度": "普通"
                    }
                    line = str(len(rows)+1)
                    row = ET.SubElement(rows, X+"row", r=line)
                    for j, header in enumerate(headers, 1):
                        v = header if not i else field.get(header, "")
                        c = ET.SubElement(row, X+"c", r=column(j)+line, t="inlineStr")
                        ET.SubElement(ET.SubElement(c, X+"is"), X+"t").text = v
                data = ET.tostring(sheet, encoding="utf-8", xml_declaration=True)
            dst.writestr(name, data)


def verify(root, size, edit):
    expected = {str(n).zfill(7) for n in range(1, size+1)}
    if edit == "edited":
        expected = {str(size).zfill(7)}
    ids, numbers, filenames = set(), set(), set()
    for path in (root/edit).glob("*.zip"):
        with ZipFile(path) as z:
            assert not z.testzip()
            meta = json.loads(z.read("生成清单.json"))
            files = meta["included"]
            assert len(z.namelist()) == 2*len(files)+1 and len(meta["rows"]) == size
            assert meta["generated"]["failures"] == 0
            for rec in files:
                key = rec["recordId"]
                assert key in expected and key not in ids
                ids.add(key)
                for name in (rec["word"],rec["draft"]):
                    assert name.lower() not in filenames
                    assert "/" not in name and "\\" not in name
                    filenames.add(name.lower())
                raw, draft = z.read(rec["word"]), z.read(rec["draft"])
                assert hashlib.sha256(raw).hexdigest() == rec["wordSha256"]
                assert hashlib.sha256(draft).hexdigest() == rec["draftSha256"]
                saved = json.loads(draft)
                assert rec["version"] == (1 if edit=="initial" else 2)
                number = ("QA-2026-12-"+str(int(key)).zfill(3) if size==1
                          else ("NOTICE-" if size==100 else "RECT-")+str(int(key)).zfill(5))
                assert number not in numbers
                numbers.add(number)
                if size == 1:
                    assert saved["seq"]=="001" and saved["stem"]=="QA"
                else:
                    assert saved["number"]==number
                with ZipFile(io.BytesIO(raw)) as d:
                    assert d.testzip() is None
                    xml = ET.fromstring(d.read("word/document.xml"))
                    text = "".join(n.text or "" for n in xml.iter(W+"t"))
                    assert number in text and "示例服务站" in text and "12.30" in text
                    sentence = ("复核" if edit=="edited" else "核实")+"模拟设备 "+key+"，金额 12.30 元。"
                    assert saved["body"]==sentence and sentence in text
    assert ids == expected, (len(ids),len(expected))
    print("Independent readback",size,edit,len(ids),"distinct Word files + drafts")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    action, directory, count, mode = sys.argv[1:]
    {"make":make,"verify":verify}[action](Path(directory),int(count),mode)
