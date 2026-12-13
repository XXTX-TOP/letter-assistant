"""Exercise the release archive on a fresh host with no desktop or Office dependencies."""
from pathlib import Path
import json
import os
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

archive = Path(sys.argv[1]).resolve()
repo = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    with ZipFile(archive) as z:
        assert z.testzip() is None
        assert not any(n.endswith((".docx",".pdf",".草稿.json")) for n in z.namelist())
        z.extractall(folder)
    cwd = folder/"skills/work-contact-letter"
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
