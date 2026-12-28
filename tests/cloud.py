"""Exercise the release archive on a fresh host with no desktop or Office dependencies."""
from pathlib import Path
from base64 import b64encode
import json
import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from xml.etree import ElementTree as ET
from tempfile import TemporaryDirectory
from zipfile import ZipFile

if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted":
    raise SystemExit("请在 GitHub Actions 上复核云端包。")

def check_followup(root, cwd, env, version, document):
    """Exercise the shipped CLI without access to the checkout or the user's tasks."""
    future = (datetime.now(timezone(timedelta(hours=8))) + timedelta(days=7)).strftime("%Y-%m-%d 17:40")
    task = dict(title="内部复查跟办", remind=future, repeat="weekly", accept="分点位核对照片")
    payload = dict(project="示例园区", tasks=[task, task, dict(title="只列待办", due="明天"),
                                         dict(title="过期时间", remind="2020-01-01 10:00")])

    def invoke(request, name, *options, rejected=False):
        source = root/"followup-input.json"
        source.write_text(json.dumps(request, ensure_ascii=False), encoding="utf-8")
        dest = root/name
        result = subprocess.run([sys.executable, "-I", "-S", "scripts/quick.py", source, dest, *options],
                                cwd=cwd, env=env, capture_output=True, text=True, timeout=100)
        if rejected:
            assert result.returncode and not dest.exists(), name
            return
        assert not result.returncode, result.stderr
        receipt = json.loads(result.stdout)
        assert receipt["version"] == version and receipt["scheduled"] == 0
        assert receipt["files"] == sorted(p.name for p in dest.iterdir())
        return receipt

    only = invoke(payload, "tasks-only")
    assert not only["verified"] and only["files"] == ["tasks.json", "待办.txt"]
    pair = invoke(dict(payload, document=document, handoff=dict(scope="仅核对两处点位")),
                  "followup", "--calendar", "--codex")
    assert pair["verified"] and (pair["tasks"], pair["ready"], pair["checkTime"]) == (3, 1, 1)
    dest = root/"followup"
    assert (dest/"tasks.json").read_bytes() == (root/"tasks-only"/"tasks.json").read_bytes()
    assert "仅核对两处点位" in (dest/"Codex交接.txt").read_text(encoding="utf-8-sig")
    cal = (dest/"提醒.ics").read_bytes()
    assert cal.count(b"BEGIN:VEVENT") == 1 and b"RRULE:FREQ=WEEKLY" in cal
    assert max(map(len, cal.splitlines())) <= 75
    with ZipFile(dest/"letter.docx") as doc:
        assert "内部复查跟办" not in doc.read("word/document.xml").decode()
    assert "内部复查跟办" not in (dest/"draft.json").read_text(encoding="utf-8")
    invoke(dict(payload, tasks=[task, dict(task, due="不同期限")]), "ambiguous", rejected=True)
    invoke(dict(payload, document=dict(document, to="")), "invalid", rejected=True)
    invoke(dict(payload, document=dict(kind="公告", title="示例", body="示例", issuer="其他园区客户服务中心")),
           "wrong-project", rejected=True)
    print("Dot version, verified Word pair, private follow-up, calendar and handoff OK", version)


archive = Path(sys.argv[1]).resolve()
repo = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    with ZipFile(archive) as z:
        assert z.testzip() is None
        assert len(z.namelist()) == len(set(z.namelist())), "duplicate archive entries"
        manifest = ".codex-plugin/plugin.json"
        version = json.loads((repo/manifest).read_bytes())["version"]
        assert archive.name == f"LetterAssistant-{version}-Dot.zip", "Dot archive version mismatch"
        # A stale package may have the right filename even when the script wasn't updated.
        for part in (manifest, "skills/work-contact-letter/SKILL.md",
                     "skills/work-contact-letter/scripts/quick.py"):
            assert z.read(part) == (repo/part).read_bytes(), f"stale Dot component: {part}"
        def fixed_entries(archive):
            for item in archive.infolist():
                assert item.date_time == (2020, 1, 1, 0, 0, 0), item.filename
                assert item.create_system == 3 and item.external_attr >> 16 == 0o100644, item.filename
                assert not item.extra and "\\" not in item.filename
        fixed_entries(z)
        from io import BytesIO
        with ZipFile(BytesIO(z.read("skills/work-contact-letter/engine/base.zip"))) as nested:
            fixed_entries(nested)
        assert z.read("LICENSE.txt") == (repo/"LICENSE").read_bytes(), "Plugin must carry the project license"
        assert not any(n.lower().endswith((".doc",".docx",".dotx",".pdf",".草稿.json",".模板.json")) for n in z.namelist())
        fonts = [n for n in z.namelist() if n.lower().endswith((".ttf",".ttc",".otf",".woff",".woff2"))]
        assert len(fonts)==2 and {Path(f).name for f in fonts}=={"LetterFang.ttf","Song.ttf"}
        for name in fonts:
            assert z.read(name)==(repo/"fonts"/Path(name).name).read_bytes()
        z.extractall(folder)
    cwd = folder/"skills/work-contact-letter"
    plugin = json.loads((folder/".codex-plugin/plugin.json").read_text(encoding="utf-8"))
    assert (folder/plugin["skills"]/plugin["name"]).resolve() == cwd.resolve()
    header, metadata, guide = (cwd/"SKILL.md").read_text(encoding="utf-8").split("---\n", 2)
    assert not header
    fields = dict(line.split(": ", 1) for line in metadata.strip().splitlines())
    assert fields["name"] == plugin["name"]
    for label in ("工作联系函", "会议纪要", "约谈记录表", "考核单", "警告通知书", "整改通知书", "工程维改工作报告", "项目请示", "户内整改日报", "项目合同", "突发事件处理记录表", "工程管理表单", "工作报事单", "业主通知"):
        assert label in fields["description"] and label in guide
    assert all(s in guide for s in ("letter-assistant/v1", "project-document/v1", "scripts/verify.py"))
    env = dict(PATH=os.environ["PATH"], HOME=tmp, TZ="UTC")
    if os.name == "nt":
        env["SystemRoot"]=os.environ["SystemRoot"]
    def run(*args):
        subprocess.run(args, cwd=cwd, env=env, check=True)
    data=dict(format="letter-assistant/v1",subject="关于现场复核的函（排版示例）",to="示例单位",
              date="2026-12-13",numberYear="2025",numberMonth="7",seq="012",level="紧急",
              body="请协助核对本次复核事项。\n请书面反馈 A & B <测试> 的情况。",closing="特此函达。")
    check_followup(folder, cwd, env, plugin["version"], data)
    sample=folder/"sample.json"
    sample.write_text(json.dumps(data),encoding="utf-8")
    a,b=folder/"node",folder/"python"
    run("node","scripts/render.cjs",sample,a)
    run(sys.executable,"-I","-S","scripts/plain.py",sample,b)
    for dest in (a,b):
        run(sys.executable,"-I","-S","scripts/verify.py",dest)
        run(sys.executable,repo/"tests/check.py",dest/"letter.docx")
    with ZipFile(a/"letter.docx") as js, ZipFile(b/"letter.docx") as py:
        assert sorted(js.namelist())==sorted(py.namelist())
        assert all(js.read(n)==py.read(n) for n in js.namelist())
        body=js.read("word/document.xml").decode()
        for text in ("2025-07-012","2026.12.13","2026年12月13日","A &amp; B &lt;测试&gt;"):
            assert text in body
        assert "TOKEN_" not in body
    # Desktop and portable tools share one schema. Run the actual shipped
    # commands outside the repository, with only a throwaway home directory.
    meta = json.loads(subprocess.check_output(["node","scripts/preset.cjs","list","--details"], cwd=cwd, env=env))
    assert len(meta) >= 145 and len({x["name"] for x in meta}) == len(meta)
    info = {row["name"]: row for row in meta}
    # Public descriptions must point to real slots in fresh drafts. A nested
    # form may not accept ordinary body fields, even if it has a title on paper.
    for row in meta:
        assert row["fields"] and row["fieldTypes"].keys() == row["fields"].keys(), row["name"]
        assert all(isinstance(v, str) and v.strip() for v in row["fields"].values())
    subprocess.run(["node","-e",r"""
        const assert = require('node:assert/strict');
        const preset = require('./engine/src/template-preset.js');
        const forms = require('./engine/src/forms.js');
        const get = (obj,key) => key.split('.').reduce((v,k) => v?.[k],obj);
        for (const row of JSON.parse(require('node:fs').readFileSync(0,'utf8'))) {
            const fresh = preset.fresh(row.name);
            const data = row.fieldScope ? get(fresh,row.fieldScope) : fresh;
            for (const key of Object.keys(row.fields))
                assert.notEqual(get(data,key),undefined,row.name+' '+key);
            if (!row.columns) continue;
            const rows = get(fresh,row.columnPath);
            assert(Array.isArray(rows),row.name);
            if (row.columnPath==='rows') {
                assert.deepEqual(Object.keys(row.columns),['0','1','2']);
                continue;
            }
            const sample = row.columnPath==='sheet.entries' ? forms.entry(forms.records.get(row.name)) : rows[0];
            assert.deepEqual(Object.keys(row.columns).sort(),Object.keys(sample).sort(),row.name);
        }
    """], cwd=cwd, env=env, input=json.dumps(meta).encode(), check=True)
    dispatch = info["印发通知"]
    assert "联合发文机关" in dispatch["fields"]["dept"]
    for key, field_type in {"prefix": "text", "year": "digits", "serial": "digits", "note": "boolean"}.items():
        assert dispatch["fieldTypes"]["dispatch." + key] == field_type
    daily = info["户内整改日报"]
    assert daily == json.loads(subprocess.check_output(
        ["node","scripts/preset.cjs","describe","户内整改日报"], cwd=cwd, env=env))
    assert daily["fieldScope"] == "daily" and len(daily["ratios"]) == 5 and len(daily["balances"]) == 6
    for item in daily["ratios"] + daily["balances"]:
        key = item["key"]
        assert daily["fields"][key] == item["label"] and daily["fieldTypes"][key] == "computed"
        for source in ("total", "closed"):
            assert daily["fields"][item[source]] and daily["fieldTypes"][item[source]] == "digits"
    for prefix, label in (("sold", "已售"), ("unsold", "未售"), ("urgent", "加急")):
        assert all(label in daily["fields"][prefix+suffix] for suffix in ("Closed","Total","Open","Rate"))
    assert list(daily["workRateFields"]) == daily["workRates"]
    assert list(daily["workRateFields"].values()) == ["施工单位","工种","累计问题","正式销项"]
    assert info["工作联系函"]["fields"]["subject"] == "主题"
    assert "title" not in info["工作联系函"]["fields"]
    assert list(info["会议纪要"]["columns"].values()) == ["工作事项","责任主体","完成时限"]
    assert info["会议纪要"]["fieldTypes"]["date"] == "date"
    assert "attendees" not in info["会议通知"]["fields"] and "参会人员" in info["会议通知"]["bodySections"]
    assert info["工作报事单"]["fieldScope"] == "sheet" and "body" not in info["工作报事单"]["fields"]
    assert info["工程维改工作报告"]["columnPath"] == "job.areas"
    assert info["项目合同"]["fieldScope"] == "contract" and len(info["项目合同"]["variants"]) == 3
    assert info["考核单"]["copies"] == ["存根", "回执"]
    assert "施工内容" in info["工程进度记录表"]["columns"].values()
    run("node", "scripts/preset.cjs", "new", "会议纪要", folder/"minute.json")
    minute = json.loads((folder/"minute.json").read_text(encoding="utf-8"))
    minute.update(layout="brief", grid="custom", headers=["材料","数量","型号"],
                  rows=[["模拟材料", "130", "模拟型号"]], body="模拟保留文字", venue="模拟地点")
    (folder/"minute.json").write_text(json.dumps(minute), encoding="utf-8")
    run("node", "scripts/preset.cjs", "make", folder/"minute.json", folder/"sample.模板.json", "示例会议",
        "--organization", "--wording")
    inspection = json.loads(subprocess.check_output(
        ["node","scripts/preset.cjs","inspect",folder/"sample.模板.json"], cwd=cwd, env=env))
    assert inspection["options"] == {"rows": True, "organization": True, "wording": True}
    details = inspection["details"]
    assert details["layout"] == "纪要式" and "masthead" in details["fields"] and "recordCode" not in details["fields"]
    assert details["columnPath"] == "rows" and list(details["columns"].values()) == minute["headers"]
    assert "模拟" not in json.dumps(inspection, ensure_ascii=False)
    run("node", "scripts/preset.cjs", "open", folder/"sample.模板.json", folder/"other.json")
    new = json.loads((folder/"other.json").read_text(encoding="utf-8"))
    assert new["kind"] == "会议纪要" and not new["attendees"]
    assert new["venue"] == minute["venue"] and new["body"] == minute["body"]
    assert new["headers"] == minute["headers"] and new["rows"] == [["","",""]]
    maps = [{"name":"主题","find":data["subject"]}]
    (folder/"map.json").write_text(json.dumps(maps), encoding="utf-8")
    (folder/"values.json").write_text(json.dumps({"主题":"全新标题，带引号 “A & B”"}), encoding="utf-8")
    cli = [sys.executable, "-I", "-S", "scripts/word_template.py"]
    run(*cli, "inspect", a/"letter.docx", "--suggest")
    run(*cli, "make", a/"letter.docx", "--map", folder/"map.json", "--out", folder/"test.dotx")
    run(*cli, "fill", folder/"test.dotx", "--values", folder/"values.json", "--out", folder/"copy.docx")
    with ZipFile(folder/"copy.docx") as result:
        text = "".join(ET.fromstring(result.read("word/document.xml")).itertext())
        assert "全新标题，带引号 “A & B”" in text and data["subject"] not in text and "{{" not in text
    print("All Word parts identical. No Mac, desktop editor or locally installed Office font required.")
    from paired_output import exercise
    exercise(cwd, env, folder)
    projects = [
        dict(kind="印发通知", title="巡查工作规定", issuer="甲局", dept="乙局", to="各站", body="请执行。",
             dispatch=dict(prefix="国办发", year="2025", serial="００４１", note=False)),
        dict(kind="户内整改日报", daily=dict(project="示例园区", month="2", day="29", homes="2", total="4", closed="0",
            firms=[dict(name="示例单位", issues=[dict(label="例项", count="2")], dueHour="0")])),
        dict(kind="项目请示", title="关于样本项目采购固定资产的请示", body="请核对设施现状和拟购数量。",
             request=dict(project="样本项目", category="固定资产采购", serial="8", terms="合同条件待核。", decision="请审定拟购方案。")),
        dict(kind="会议纪要", title="样本例会", venue="第一会议室", body="核对工程资料。", rows=[["复查", "示例组", "另行通知"]]),
        dict(kind="温馨提示", title="现场通行温馨提示", to="各位业主", body="## 注意事项\n请按标识通行。", issuer="示例服务中心", showDate=False),
        dict(kind="整改通知书", title="装修整改通知书", body="资料尚未补充。", issuer="示例服务中心",
             rect=dict(room="1-101", actions="补充报备资料。", due="按约定反馈。", receipt="both")),
        dict(kind="工程维改工作报告", title="样本工程维改工作报告", body="请核对资料。",
             job=dict(project="样本", areas=[dict(name="公区", total="11", closed="3", progress="公区：复核中。")]))
    ]
    china = timezone(timedelta(hours=8))
    today = datetime.now(china).date().isoformat()
    # All inputs below are synthetic, including the one-pixel site photo.
    photo = dict(url="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", w=1, h=1)
    repeated = folder/"repeated.json"
    repeated.write_text(json.dumps(dict(data, embed=False, numberYear="", numberMonth="", blocks=[
        dict(kind="photo", caption="本项目现场", pics=[photo, photo]),
        dict(kind="photo", caption="复核照片", pics=[photo]),
    ])), encoding="utf-8")
    repeated_out = folder/"repeated"
    run("node","scripts/render.cjs",repeated,repeated_out)
    run(sys.executable,"-I","-S","scripts/verify.py",repeated_out)
    with ZipFile(repeated_out/"letter.docx") as doc:
        assert doc.testzip() is None
        assert len([n for n in doc.namelist() if n.startswith("word/media/") and n.endswith(".png")]) == 1
        root=ET.fromstring(doc.read("word/document.xml"))
        drawings=[n.attrib["id"] for n in root.iter() if n.tag.endswith("}docPr")]
        assert len(drawings)==len(set(drawings))==4
        assert "本项目现场" in "".join(root.itertext()) and "复核照片" in "".join(root.itertext())
        entries = [[name, b64encode(doc.read(name)).decode() if name.endswith((".jpeg", ".png")) else doc.read(name).decode()]
                   for name in doc.namelist()]
    saved = repeated_out/"draft.json"
    draft = json.loads(saved.read_text(encoding="utf-8"))
    # Keep image bytes and drawing count intact. Only the target or paragraph changes.
    subprocess.run(["node", "-e", r"""
        const assert=require('node:assert/strict');
        const {inspect}=require('./engine/src/paired-output.cjs');
        const [draft,parts]=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
        const {m}=require('./engine/src/letter.js').prepare(draft);
        const files=new Map(parts.map(([k,v])=>[k,/\.(jpeg|png)$/.test(k)?Buffer.from(v,'base64'):v]));
        inspect([...files],m);
        const rels='word/_rels/document.xml.rels',body='word/document.xml';
        const bad=new Map(files);
        bad.set(rels,files.get(rels).replace(/media\/image\d+\.png/,'media/image4.jpeg'));
        assert.throws(()=>inspect([...bad],m),/图片关系/);
        const xml=files.get(body),pic=xml.match(/<w:drawing>[\s\S]*?<\/w:drawing>/g)[1];
        files.set(body,xml.replace(pic,'').replace('本项目现场</w:t>','本项目现场</w:t>'+pic));
        assert.throws(()=>inspect([...files],m),/图片位置/);
    """], cwd=cwd, env=env, input=json.dumps([draft, entries]).encode(), check=True)
    legacy = {k:v for k,v in draft.items() if k not in ("numberYear","numberMonth","template","footerMode")}
    saved.write_text(json.dumps(legacy), encoding="utf-8")
    run(sys.executable,"-I","-S","scripts/verify.py",repeated_out)
    for invalid, reason in ((dict(draft, version=2), "草稿版本"), (json.loads(json.dumps(draft)), "草稿图片尺寸")):
        if invalid["version"] == 1:
            invalid["blocks"][0]["pics"][0]["w"] = 0
        saved.write_text(json.dumps(invalid), encoding="utf-8")
        result = subprocess.run([sys.executable, "-I", "-S", "scripts/verify.py", repeated_out],
                                cwd=cwd, env=env, capture_output=True, encoding="utf-8")
        assert result.returncode and reason in result.stderr
    saved.write_text(json.dumps(draft), encoding="utf-8")
    forms = [
        ("考核单", dict(day="2024-02-29", employeeId="000136", detail="模拟事项\n待复核", formNumber="TEST-01", comment="模拟说明"), "000136"),
        ("警告通知书", dict(day="2024-02-29", employeeId="000137", level="首次", times="1", basis="模拟条款"), "首次（√）"),
        ("突发事件处理记录表", dict(day="2024-02-29", time="09:48", place="示例楼", summary="模拟现场记录", photos=[photo]), "模拟现场记录"),
        ("工程进度记录表", dict(project="示例区", entries=[dict(day="2024-02-29", content="模拟施工内容")]), "模拟施工内容"),
        ("对外委托项目（工程）验收表", dict(project="示例区", content="核对委托内容"), "核对委托内容"),
        ("工程整改通知单", dict(content="模拟整改内容", deadline="待确认"), "模拟整改内容"),
        ("质保金退款申请表", dict(due="12000", paid="11900", withheld="模拟扣款原因"), "模拟扣款原因"),
        ("施工材料样本确认表", dict(entries=[dict(name="模拟样本", quantity="2")]), "模拟样本"),
        ("施工材料进场确认表", dict(entries=[dict(name="模拟进场材料", model="型号甲")]), "模拟进场材料"),
        ("维改工程需求申请表", dict(description="模拟现场勘查", photos=[photo]), "模拟现场勘查"),
        ("约谈记录表", dict(day="2024-02-29", time="09:03", subject="服务专题", target="示例服务商",
                     entries=[dict(issue="模拟事项", reply="待核", action="提交记录", owner="示例单位", deadline="按约谈记录")],
                     feedbackBy="2024-03-01", effectiveOn="2024-01-01"), "模拟事项"),
        ("工作报事单", dict(subject="示例庭院报事", contact="示例人员", area="示例区", target="门禁"), "示例庭院报事"),
        ("计划停水通知", dict(schedule="示例时段", site="示例区域", item4="自定事项", issued="2024-02-29"), "自定事项"),
        ("电梯保养通知", dict(workDate="2024-03-01", issued="2024-02-29", place="示例楼", reserve="one"), "每单元保留一部"),
        ("全域消杀温馨提示", dict(phase="done", bait="yes", workDate="2024-02-29", issued="2024-02-29"), "园区隐蔽点位已投放"),
        ("节假日装修停工通知", dict(holiday="示例节", firstDay="2024-03-01", lastDay="2024-03-02", issued="2024-02-29"), "示例节"),
        ("装修用水防渗漏温馨提示", dict(salutation="示例小区业主您好！"), "示例小区业主您好！"),
        ("装修施工温馨提示", dict(issued="2024-02-29", show1="no", room="示例单户", photos=[photo]), "示例单户"),
    ]
    contracts = [
        (dict(type="service", sumpScope="no", tax="3", instalments="7",
              quotes=[dict(label="示例清掏", mode="unit", price="500", count="10", times="2"),
                      dict(label="示例包干", mode="flat", price="2000")]), ("11650.49", "349.51", "1714.32")),
        (dict(type="sump", qty="3", unit="110.10", basis="net", tax="3"), ("340.21", "330.30", "9.91")),
        (dict(type="pump", gross="100.03", firstRate="30", paidTo="95", tax="3"), ("30.01", "65.02", "5.00")),
    ]
    expected_forms = {k: text for k, _, text in forms}
    expected_contracts = {q["type"]: values for q, values in contracts}
    assert len(expected_forms) == 18 and len(expected_contracts) == 3
    projects.extend(dict(kind=k, sheet=q) for k, q, _ in forms)
    projects.extend(dict(kind="项目合同", contract=dict(project="示例区", a=dict(name="示例委托方"), b=dict(name="示例施工方"), **q)) for q, _ in contracts)
    incident = next(p for p in projects if p["kind"] == "突发事件处理记录表")
    incident["marks"] = {"sheet.summary": [[0, 2, 3, "FF0000"]]}
    for i, fields in enumerate(projects):
        item = dict(format="project-document/v1", **fields)
        if fields["kind"] != "户内整改日报" and "sheet" not in fields and "contract" not in fields:
            item["date"] = "2024-02-29"
        sample.write_text(json.dumps(item), encoding="utf-8")
        out = folder / f"project{i}"
        run("node", "scripts/render.cjs", sample, out)
        run(sys.executable, "-I", "-S", "scripts/verify.py", out)
        draft=json.loads((out/"draft.json").read_text(encoding="utf-8"))
        assert draft["date"] == item.get("date", "") and draft["kind"] == item["kind"]
        assert not list(out.glob("*.ttf"))
        if fields["kind"] == "户内整改日报":
            assert draft["daily"]["rate"] == "0%" and not draft["daily"]["month"] == ""
        with ZipFile(out / "letter.docx") as z:
            root = ET.fromstring(z.read("word/document.xml"))
            text = "".join("".join(root.itertext()).split())
            w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            if item["kind"] == "印发通知":
                ps = root.findall(w+"body/"+w+"p")
                lines = ["".join(t.text or "" for t in p.iter(w+"t")) for p in ps]
                assert lines[:3] == ["甲局　　乙局关于印发《巡查工作规定》的通知", "国办发〔2025〕41号", "各站："]
                assert ps[1].find(w+"pPr/"+w+"jc").get(w+"val") == "center"
                assert "此件公开发布" not in text and draft["dispatch"]["serial"] == "41"
            if "sheet" in item:
                assert expected_forms[item["kind"]] in text, item["kind"]
                if item["kind"] == "装修用水防渗漏温馨提示":
                    assert draft["sheet"]["issued"] in {today, datetime.now(china).date().isoformat()}
                if "marks" in item:
                    marked = [r for r in root.iter(w + "r") if "".join(r.itertext()) == "模拟"]
                    assert any(r.find(".//" + w + "b") is not None and r.find(".//" + w + "u") is not None
                               and r.find(".//" + w + "color").get(w + "val") == "FF0000" for r in marked)
            if item["kind"] in ("考核单", "警告通知书"):
                code = item["sheet"]["employeeId"].encode("ascii")
                xml = z.read("word/document.xml")
                assert xml.count(code) == 2
                # Change only the receipt, leaving the retained copy and the draft unchanged.
                dest = folder / (out.name + "-mismatch")
                dest.mkdir()
                (dest/"draft.json").write_bytes((out/"draft.json").read_bytes())
                with ZipFile(dest/"letter.docx", "w") as changed:
                    for part in z.namelist():
                        changed.writestr(part, b"000999".join(xml.rsplit(code, 1)) if part == "word/document.xml" else z.read(part))
                result = subprocess.run([sys.executable, "-I", "-S", "scripts/verify.py", dest], cwd=cwd, env=env,
                                        capture_output=True, encoding="utf-8")
                assert result.returncode and "回执" in result.stderr
            if "contract" in item:
                assert all(s in text for s in expected_contracts[item["contract"]["type"]]), item["contract"]["type"]
                # A modified saved draft must not certify a mismatched Word file.
                if draft["contract"]["type"] == "sump":
                    draft["contract"]["unit"] = "130.10"
                    (out / "draft.json").write_text(json.dumps(draft), encoding="utf-8")
                    result = subprocess.run([sys.executable, "-I", "-S", "scripts/verify.py", out], cwd=cwd, env=env,
                                            capture_output=True, encoding="utf-8")
                    assert result.returncode and "合同总价或税额" in result.stderr
    print(f"{len(projects)} project documents passed, including {len(forms)} forms and {len(contracts)} contract variants.")
