"""Text-only fallback for a Python 3.9+ cloud computer without Node."""
import datetime as dt
import json
import os
from tempfile import TemporaryDirectory
from pathlib import Path
import re
import sys
from xml.sax.saxutils import escape
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile
# Python isolated mode does not put the script directory on sys.path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from verify import verify

ENGINE = Path(__file__).resolve().parents[1] / "engine"


def publish(folder, parts, draft):
    folder = folder.absolute()
    if folder.parent == folder or folder == Path.cwd():
        raise ValueError("请指定新的输出子目录")
    folder.parent.mkdir(parents=True, exist_ok=True)

    def checked_empty():
        if folder.is_symlink() or folder.exists() and (not folder.is_dir() or any(folder.iterdir())):
            raise FileExistsError("请使用新输出目录，原有文件已保留")
        return folder.exists()

    checked_empty()
    with TemporaryDirectory(prefix=".letter-pair-", dir=folder.parent) as name:
        stage = Path(name)
        with ZipFile(stage/"letter.docx", "x", ZIP_DEFLATED) as z:
            for key, body in parts.items():
                z.writestr(key, body)
        with (stage/"draft.json").open("x", encoding="utf-8") as f:
            json.dump(draft, f, ensure_ascii=False)
        number = verify(stage)
        # Replacing only an empty directory is atomic on POSIX. Windows
        # requires the destination to be absent when moving a directory.
        removed = checked_empty() and os.name == "nt"
        if removed:
            folder.rmdir()
        try:
            stage.rename(folder)
        except OSError:
            if removed and not folder.exists():
                folder.mkdir(mode=0o700, exist_ok=True)
            raise
        return number


def plain(source, folder):
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat()
    data = json.loads(source.read_text(encoding="utf-8-sig"))
    data.pop("format", None)
    d = dict(version=1, to="", subject="", body="", date=today, signDate="", sync=True,
             template="legacy", mode="both", footerMode="standard", numberYear="", numberMonth="", seq="", level="普通",
             closing="", attachment="", org="深圳市北方物业管理有限公司", branch="湖南分公司",
             stem="BFWY/HN", agent="", receiver="", salute="auto", blocks=[], embed=True)
    for k in data:
        if k not in d or type(d[k]) is not type(data[k]):
            raise ValueError("无效字段 "+k)
        if k in ("version","template","mode","footerMode","salute","blocks","embed","org","branch","stem") and data[k]!=d[k]:
            raise ValueError("该设置需使用 Node 版 "+k)
    d.update(data)
    for key in ("subject","to","closing","agent","receiver"):
        d[key]=re.sub(r"[\t\r\n]+", " ", d[key]).strip()
    if "signDate" in data and "sync" not in data:
        d["sync"]=False
    if d["sync"]:
        d["signDate"]=d["date"]
    issue, sign = (dt.date.fromisoformat(d[k]) for k in ("date", "signDate"))
    if min(issue.year,sign.year)<1900 or d["level"] not in ("普通","紧急","加急"):
        raise ValueError("日期或紧急程度无效")
    d["subject"]=re.sub("^主题\\s*[:：]","",d["subject"].strip()).strip()
    d["to"]=re.sub("^致\\s*[:：]","",d["to"].strip()).rstrip("：:").strip()
    if not d["to"] or not d["subject"]:
        raise ValueError("请明确收文单位和主题")
    for k,limit in dict(to=90,subject=180,body=50000,closing=300,agent=20,receiver=20,attachment=50000).items():
        if len(d[k])>limit or (k in ("to","subject","body") and not d[k].strip()):
            raise ValueError("请检查 "+k)
    for k,pattern in [("numberYear",r"(?:19|[2-9][0-9])[0-9]{2}"),("numberMonth","0?[1-9]|1[0-2]"),("seq","[0-9]{1,3}")]:
        if d[k] and not re.fullmatch(pattern,d[k]):
            raise ValueError("请检查 "+k)
    if d["seq"]:
        d["seq"]=d["seq"].zfill(3)
    no="-".join((d["stem"],d["numberYear"] or str(issue.year),(d["numberMonth"] or str(issue.month)).zfill(2),d["seq"] or "___"))
    with ZipFile(ENGINE/"base.zip") as z:
        parts={name:z.read(name) for name in z.namelist()}
    xml=parts["word/document.xml"].decode()
    # Replace text nodes exactly once so user text cannot become a template instruction.
    values={"TOKEN_"+k.upper():d[k] for k in ("subject","to","agent","receiver")}
    values.update({"BFWY/HN-2000-01-001":no, "2000.1.2":f"{issue.year}.{issue.month}.{issue.day}",
                   "2000年1月2日":f"{sign.year}年{sign.month}月{sign.day}日"})
    marks=iter(("加急","紧急","普通"))
    xml=re.sub(r"(?<=>)[☑□](?=</w:t>)",lambda m:"☑" if next(marks)==d["level"] else "□",xml)
    paragraphs=list(re.finditer(r"<w:p>.*?</w:p>",xml,re.S))
    first,last,closing=[next(p for p in paragraphs if name in p[0]) for name in ("TOKEN_FIRST","TOKEN_LAST","TOKEN_CLOSE")]
    lines=[t.strip() for t in d["body"].splitlines() if t.strip()]
    tail=[d["closing"]] if d["closing"] and d["closing"]!=lines[-1] else []
    items=[t.strip() for t in d["attachment"].splitlines() if t.strip()]
    for i,name in enumerate(items):
        name=re.sub("^附件[:：]\\s*","",name)
        if len(items)>1:
            name=str(i+1)+"、"+re.sub(r"^[0-9]+[、.．]\s*","",name)
        tail.append(("附件：" if not i else "")+name)
    content=[]
    for i,line in enumerate(lines+tail):
        base=first[0] if i<len(lines)-1 else last[0]
        if re.match("^[一二三四五六七八九十百]+[、.．]",line) and len(line)<=42:
            base=last[0].replace('w:firstLine="560"','w:firstLine="0"')
        content.append(re.sub("TOKEN_FIRST|TOKEN_LAST",lambda m:escape(line),base))
    replace=lambda text:re.sub("|".join(map(re.escape,values)),lambda m:escape(values[m[0]]),text)
    xml=replace(xml[:first.start()])+"".join(content)+replace(xml[closing.end():])
    parts["word/document.xml"]=xml.encode()
    parts["word/media/image4.jpeg"]=(ENGINE/"src/logo.jpg").read_bytes()
    parts["word/media/color.svg"]=json.loads((ENGINE/"src/assets/brand-vectors.json").read_text(encoding="utf-8"))["color"].encode()
    attrs="{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    fonts=ET.fromstring(parts["word/fontTable.xml"]).iter(attrs+"embedRegular")
    for n,face in enumerate(("LetterFang.ttf","Song.ttf"),1):
        key=bytes.fromhex(next(fonts).get(attrs+"fontKey").strip("{}").replace("-",""))[::-1]
        raw=bytearray((ENGINE/"fonts"/face).read_bytes())
        for j in range(32):
            raw[j]^=key[j%16]
        parts[f"word/fonts/font{n}.odttf"]=raw
    print(publish(folder, parts, d))


if __name__=="__main__":
    plain(Path(sys.argv[1]),Path(sys.argv[2]))
