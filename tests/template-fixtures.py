"""Cross-check synthetic template files only, never use local user documents."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED

if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted":
    raise SystemExit("仅在 GitHub 托管运行器上使用模拟样稿。")
root, mode = Path(sys.argv[1]), sys.argv[2]
body = "word/document.xml"
types = "[Content_Types].xml"
w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
tool = Path(__file__).resolve().parents[1]/"skills/work-contact-letter/scripts/word_template.py"


def read(file):
    with ZipFile(root/file) as z:
        assert z.testzip() is None
        return {k: z.read(k) for k in z.namelist()}


def put(name, parts):
    with ZipFile(root/name, "x", ZIP_DEFLATED) as z:
        for key, data in parts.items():
            z.writestr(key, data)


def run(*args, ok=True):
    r = subprocess.run([sys.executable, "-I", "-S", tool, *args], cwd=root, text=True, capture_output=True)
    assert (r.returncode == 0) == ok, (args, r.stderr)
    if ok:
        return json.loads(r.stdout)
    assert "Traceback" not in r.stderr
    return r.stderr


def data(name, x):
    (root/name).write_text(json.dumps(x), encoding="utf-8")
    return name


values = {"项目": "示例甲 & 乙", "编号": "000031", "内容": "第一次复查\n第二次 <回查> 🏠"}
fields = {"项目": 2, "编号": 1, "内容": 1}
if mode == "make":
    parts = read("letter.docx")
    prefix = """<w:p><w:r><w:t>本次项目：</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>样例</w:t></w:r><w:r><w:t>园区</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>（本次）</w:t></w:r></w:p>
<w:p><w:r><w:t>落款：样例园区</w:t></w:r></w:p>
<w:p><w:r><w:t>固定参考：样例园区</w:t></w:r></w:p>
<w:p><w:r><w:t>内容：____</w:t></w:r></w:p>
<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2200"/><w:gridCol w:w="2200"/><w:gridCol w:w="2200"/></w:tblGrid>
<w:tr><w:tc><w:p><w:r><w:t>编号</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:rPr><w:rFonts w:eastAsia="仿宋"/><w:b/><w:u w:val="single"/></w:rPr></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:p><w:r><w:t>审批签字</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>"""
    original = parts[body].decode("utf-8")
    parts[body] = re.sub(r"(<w:body\b[^>]*>)", r"\1"+prefix, original, count=1).encode("utf-8")
    put("raw.docx", parts)
    block = run("inspect", "raw.docx", "--blocks")["source"][5]
    assert block["cell"] and not block["text"]
    rules = [{"find": "样例园区", "name": "项目", "occurrence": i} for i in (1, 2)] + [
        {"find": "____", "id": "4.1", "name": "内容"}, {"id": block["id"], "blank": True, "name": "编号"}]
    output = run("make", "raw.docx", "--map", data("positions.json", rules), "--out", "python.dotx")
    assert output["fields"] == fields and output["verified"]
    split = parts[body].decode("utf-8").replace("样例</w:t>", "{{项</w:t>", 1).replace("园区</w:t>", "目}}</w:t>", 1)
    put("split.docx", {**parts, body: split.encode()})
    assert run("inspect", "split.docx")["fields"] == {"项目": 1}
    multiple = "姓名：____　房号：____　填表日期：____年__月__日　签字：____"
    mixed = parts[body].decode().replace("内容：____", multiple)
    put("mixed.docx", {**parts, body: mixed.encode()})
    proposals = run("inspect", "mixed.docx", "--suggest")["suggestions"]
    chosen = [rule for rule in proposals if rule["id"] == "4.1"]
    assert [rule["name"] for rule in chosen] == ["姓名", "房号", "填表日期"], chosen
    mixed_map = data("confirmed.json", chosen)
    made = run("make", "mixed.docx", "--map", mixed_map, "--out", "mixed.dotx")
    assert made["positions"] == 3 and "签字：____" in read("mixed.dotx")[body].decode()
    # Tabs separate editable regions of a single paragraph. A fresh label
    # resumes suggestions, while a merge continuation is never a field.
    protected = """<w:p><w:r><w:t>姓名：示例，员工签名：</w:t><w:tab/><w:t>____</w:t><w:tab/><w:t>工号：</w:t><w:tab/><w:t>____</w:t></w:r></w:p>
<w:p><w:r><w:t>签字：</w:t><w:tab/><w:tab/></w:r><w:r><w:t>____　房号：____</w:t></w:r></w:p>
<w:tbl><w:tblGrid><w:gridCol w:w="2200"/></w:tblGrid>
<w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>部门：____</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p><w:r><w:t>续格：____</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:tcPr><w:vMerge w:val="continue"/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>"""
    fixed = original.replace("<w:body>", "<w:body>"+protected, 1)
    put("protected.docx", {**parts, body: fixed.encode()})
    info = run("inspect", "protected.docx", "--blocks", "--suggest")
    assert not any(x["id"].startswith(("4.", "5.")) for x in info["source"])
    labels = [x["name"] for x in info["suggestions"] if int(x["id"].split(".")[0]) <= 5]
    assert labels == ["工号", "房号", "部门"], labels
    assert info["suggestions"][0]["id"] == "1.4" and info["suggestions"][1]["occurrence"] == 2
    put("merged-slot.docx", {**parts, body: fixed.replace("续格：____", "{{姓名}}").encode()})
    assert "合并首格" in run("inspect", "merged-slot.docx", ok=False)
    rules_out = run("inspect", "raw.docx", "--suggest")["suggestions"]
    assert any(x["name"] == "编号" and x.get("blank") for x in rules_out)
    assert not any("签字" in x["name"] for x in rules_out)
    for n, bad in enumerate(([{"find": "样例园区", "name": "项目"}],
                             [{"find": "不存在", "name": "误写"}], rules+rules[:1],
                             [{"find": "样例园区", "name": "错项", "occurrence": 0}])):
        run("make", "raw.docx", "--map", data("bad.json", bad), "--out", "bad.dotx", ok=False)
        assert not (root/"bad.dotx").exists(), n
    def tr(values):
        cells = "".join("<w:tc><w:p><w:r><w:t>"+v+"</w:t></w:r></w:p></w:tc>" for v in values)
        return "<w:tr>"+cells+"</w:tr>"
    grid = ('<w:tbl><w:tblGrid>'+'<w:gridCol w:w="1820"/>'*4+'</w:tblGrid>'
            +tr(["序号", "工作事项", "完成时限", "负责人签名"])+tr(["1", "", "", ""])+tr(["2", "", "", ""])+'</w:tbl>')
    words = ["一、会议内容", "＿＿＿＿", "＿＿＿＿", "____区域现有____，目前存在____问题，影响____。为____，现申请对____进行维修。"]
    heads = "".join("<w:p><w:r><w:t>"+s+"</w:t></w:r></w:p>" for s in words)
    numbered = original.replace("<w:body>", "<w:body>"+heads+grid, 1)
    put("numbered.docx", {**parts, body: numbered.encode()})
    guessed = run("inspect", "numbered.docx", "--suggest")["suggestions"]
    expected = ["会议内容 1", "会议内容 2", "所在区域", "现有情况", "存在问题", "影响范围", "申请目的", "申请对象",
                "工作事项 1", "完成时限 1", "工作事项 2", "完成时限 2"]
    assert [rule["name"] for rule in guessed[:12]] == expected
    assert not any("签名" in rule["name"] for rule in guessed)
    data("expected.json", expected)
    put("fake.dotx", parts)
    put("malformed.docx", {**parts, body: split.replace("目}}", "目}").encode()})
    footer = next(k for k in parts if re.match(r"word/footer.*\.xml", k))
    altered = parts[footer].decode("utf-8").replace("</w:ftr>", "<w:p><w:r><w:t>{{页尾}}</w:t></w:r></w:p></w:ftr>")
    assert "{{页尾}}" in altered
    put("footer.docx", {**parts, footer: altered.encode()})
    for bad in ("fake.dotx", "malformed.docx", "footer.docx"):
        run("inspect", bad, ok=False)
    for bad in ({}, dict(values, 错项=""), dict(values, 内容="{{编号}}"), dict(values, 编号=31)):
        run("fill", "python.dotx", "--values", data("bad.json", bad), "--out", "bad.docx", ok=False)
        assert not (root/"bad.docx").exists()
    data("values.json", values)
elif mode == "check":
    original = read("raw.docx")
    assert run("inspect", "editor.dotx")["fields"] == fields
    run("fill", "editor.dotx", "--values", "values.json", "--out", "python.docx")
    run("fill", "editor.dotx", "--values", "values.json", "--out", "python.docx", ok=False)
    for name in ("python.dotx", "editor.dotx", "editor.docx", "python.docx"):
        parts = read(name)
        assert parts.keys() == original.keys()
        for key in parts:
            if key not in (body, types):
                assert parts[key] == original[key], key
        assert any(k.startswith("word/media/") for k in parts)
        doc = ET.fromstring(parts[body])
        paragraphs = list(doc.iter(w+"p"))
        lines = ["".join(t.text or "" for t in p.iter(w+"t")) for p in paragraphs]
        assert lines[2] == "固定参考：样例园区"
        # The blank contained only a styled run, without a w:t element.
        number_run, = list(paragraphs[5].iter(w+"r"))
        assert number_run.find(w+"rPr/"+w+"rFonts").get(w+"eastAsia") == "仿宋"
        assert number_run.find(w+"rPr/"+w+"b") is not None
        assert number_run.find(w+"rPr/"+w+"u").get(w+"val") == "single"
        assert not lines[7] and lines[6] == "审批签字"
        assert next(doc.iter(w+"gridSpan")).get(w+"val") == "2"
        template = name.endswith(".dotx")
        assert (b"wordprocessingml.template.main+xml" in parts[types]) == template
        value = "{{项目}}" if template else values["项目"]
        assert lines[0] == "本次项目："+value+"（本次）" and lines[1] == "落款："+value
        runs = list(paragraphs[0].iter(w+"r"))
        assert any(r.find(w+"rPr/"+w+"b") is not None and value in "".join(r.itertext()) for r in runs)
        assert any(r.find(w+"rPr/"+w+"i") is not None and "（本次）" in "".join(r.itertext()) for r in runs)
        if not template:
            assert lines[5] == "000031" and lines[3] == "内容："+values["内容"].replace("\n", "")
            assert len(list(paragraphs[3].iter(w+"br"))) == 1
            assert "{{" not in "".join(lines) and "}}" not in "".join(lines)
else:
    raise SystemExit(2)
