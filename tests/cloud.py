"""Exercise the release archive on a fresh host with no desktop or Office dependencies."""
from pathlib import Path
import json
import os
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted":
    raise SystemExit("请在 GitHub Actions 上复核云端包。")

archive = Path(sys.argv[1]).resolve()
repo = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    with ZipFile(archive) as z:
        assert z.testzip() is None
        assert not any(n.endswith((".docx",".pdf",".草稿.json")) for n in z.namelist())
        z.extractall(folder)
    cwd = folder/"skills/work-contact-letter"
    plugin = json.loads((folder/".codex-plugin/plugin.json").read_text(encoding="utf-8"))
    assert (folder/plugin["skills"]/plugin["name"]).resolve() == cwd.resolve()
    header, metadata, guide = (cwd/"SKILL.md").read_text(encoding="utf-8").split("---\n", 2)
    assert not header
    fields = dict(line.split(": ", 1) for line in metadata.strip().splitlines())
    assert fields["name"] == plugin["name"]
    for label in ("工作联系函", "会议纪要", "整改通知书", "工程维改工作报告", "项目请示", "户内整改日报"):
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
    print("All Word parts identical. No Mac, desktop editor or locally installed Office font required.")
    projects = [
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
    for i, fields in enumerate(projects):
        item = dict(format="project-document/v1", **fields)
        if fields["kind"] != "户内整改日报":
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
