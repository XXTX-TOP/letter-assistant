"""Read back one in-memory batch template independently of the writer."""
from io import BytesIO
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

if not __debug__:
    raise RuntimeError("Assertions required")

with ZipFile(BytesIO(sys.stdin.buffer.read())) as package:
    assert package.testzip() is None
    assert package.read("说明.txt").decode() == "纯测试"
    assert package.read("empty") == b"" and package.read("bytes") == bytes([20, 30])
    data = package.read("示例/样表.xlsx")

with ZipFile(BytesIO(data)) as book:
    assert book.testzip() is None
    xml = {name: ET.fromstring(book.read(name)) for name in book.namelist()}

w = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
r = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
workbook = xml["xl/workbook.xml"]
sheets = workbook.findall(f"{w}sheets/{w}sheet")
assert [s.get("name") for s in sheets] == ["数据", "填写说明", "示范表"]
rels = {x.get("Id"): x.get("Target") for x in xml["xl/_rels/workbook.xml.rels"]}
data, notes, example = [xml["xl/" + rels[s.get(r + "id")]] for s in sheets]
assert xml["_rels/.rels"][0].get("Target") == "xl/workbook.xml"
assert not any(sheet.find(f".//{w}f") is not None for sheet in (data, notes, example))


def rows(sheet):
    return [[c.findtext(f"{w}is/{w}t") for c in row] for row in sheet.find(w + "sheetData")]


labels = ["记录ID", "房号", "登记日期", "金额", "数量", "处置类别", "备注"]
assert rows(data) == [labels]
assert rows(example) == [labels, ["000017", "01-0203", "2026-12-31", "120.50", "0", "核对,登记", "=1+2"]]
assert data.find(f".//{w}pane").get("state") == "frozen"
assert data.find(f".//{w}pane").get("topLeftCell") == "A2"
styles = xml["xl/styles.xml"].find(w + "cellXfs")
assert len(data.find(w + "cols")) == len(labels)
assert all(styles[int(c.get("style"))].get("numFmtId") == "49" for c in data.find(w + "cols"))
checks = data.find(w + "dataValidations")
assert [c.get("sqref") for c in checks] == [f"{col}2:{col}1048576" for col in "ABCDEFG"]
assert [c.get("allowBlank") for c in checks] == list("0101111")
assert all(c.get("showInputMessage") == "1" and c.get("prompt") for c in checks)
assert '使用 <原文> & "引号"' in checks[-1].get("prompt")
formulas = [c.findtext(w + "formula1") for c in checks]
assert all(len(value) <= 255 for value in formulas)
assert "DATE(" in formulas[2] and "C2" in formulas[2]
assert '"."' in formulas[3] and '"."' not in formulas[4]
name = workbook.find(f".//{w}definedName")
assert checks[5].get("type") == "list" and formulas[5] == name.get("name")
assert name.text == "'填写说明'!$B$12:$B$14"
assert [row[1] for row in rows(notes)[11:14]] == ["核对,登记", "复核 & 反馈", "等待" * 130]
