"""Verify a directory produced by the cloud letter skill without needing Office."""
import json
import re
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile


def verify_daily(q, doc):
    """Check actual paragraph order, placeholders and every business value against the saved draft."""
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    paragraphs = list(ET.fromstring(doc.read("word/document.xml")).iter(w+"p"))
    lines = ["".join(t.text or "" for t in p.iter(w+"t")) for p in paragraphs]

    def number_tokens(s):
        return re.findall(r"(?:[0-9]+(?:\.[0-9]+)?|_+)%?|—", s)

    from decimal import Decimal, ROUND_HALF_UP
    percent = ""
    if q["total"]:
        total = int(q["total"])
        if not total or (q["closed"] and int(q["closed"]) > total):
            percent = "—"
        elif q["closed"]:
            value = Decimal(q["closed"])*100/total
            percent = format(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP), "f").rstrip("0").rstrip(".")+"%"
    if percent != q["rate"]:
        raise ValueError("日报销项率与累计正式销项和问题数不符")

    def show(obj, key, size=4):
        if key == "rate":
            return percent or "____%"
        return obj[key] or "_" * size

    def take(expected):
        if not lines or lines.pop(0) != expected:
            raise ValueError("日报文字、日期或施工单位明细不符")

    take(f"{show(q,'project',8)}｜{show(q,'month')}月{show(q,'day')}日户内整改进度汇报")
    groups = [
        ("一、总体整改进度", "homes total closed open rate full partial"),
        ("二、今日整改及复查", "added returnedFirms returned checked passed failed"),
        ("三、未销项问题分布", "unassigned assigned waiting rework"),
        ("四、加急整改进度", "urgentHomes urgentTotal urgentClosed urgentOpen urgentToday affected"),
        ("五、需地产协调的施工单位及原因", ""),
        ("六、下一步安排", "plan planCheck")
    ]
    for heading, keys in groups:
        take(heading)
        if keys:
            if not lines or number_tokens(lines.pop(0)) != [show(q, k) for k in keys.split()]:
                raise ValueError("日报数量、比例或空白栏与草稿不符")
            continue
        if not q["firms"]:
            take("今日无须地产协调。")
        for f in q["firms"]:
            take("施工单位："+show(f,"name",32))
            take("涉及范围（楼栋、单元或房号）："+show(f,"range",32))
            take("具体问题及数量："+"；".join(show(r,"label",8)+"，"+show(r,"count")+"条" for r in f["issues"])+"。")
            take(f"涉及户数：{show(f,'homes')}户；问题合计：{show(f,'total')}条。")
            take("需协调原因："+show(f,"reason",48))
            take("请地产协调事项："+show(f,"request",48))
            take(f"需反馈时间：{show(f,'dueMonth')}月{show(f,'dueDay')}日{show(f,'dueHour')}时前。")
    if lines:
        raise ValueError("日报末尾出现额外内容")


def verify_project(d, doc, text):
    def require(condition, reason):
        if not condition:
            raise ValueError(reason)

    def compact(s):
        return re.sub(r"\s+", "", s)

    contents = compact(text)
    job = d.get("job")
    fields = [("" if d.get("sheet") and d["recordCode"] else d["title"]), d["body"], d["afterTable"], d["confirmation"]]
    if d["layout"] in ("minutes", "brief"):
        fields += [d[k] for k in ("host", "recorder", "venue", "attendees", "excused", "theme")]
        if d["box"] != "none":
            require("会议签到区" in text, "缺少会议签到区域")
    else:
        fields += [d[k] for k in ("issuer", "dept", "contact", "scope", "period")]
    if d["layout"] == "minutes":
        header = "".join(ET.fromstring(doc.read("word/header1.xml")).itertext())
        require("会议内容记录" in header and d["recordCode"].strip() in header, "会议表页眉错误")
        require(sum(n.startswith("word/media/") for n in doc.namelist()) == 2 * d["branding"], "会议标识数目错误")
    if d.get("kind") == "户内整改日报":
        verify_daily(d["daily"], doc)
    if d.get("rect"):
        r = d["rect"]
        fields += [r[k] for k in ("basis", "actions", "reply", "due", "review", "late", "service")]
        require("编号：" in text and "致：" in text, "整改编号或主送缺失")
        if r["receipt"] != "none":
            require(("施工方负责人签收" if r["receipt"] == "both" else "受送达人签字") in text, "签收栏缺失")
    if d.get("request"):
        q = d["request"]
        w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        root = ET.fromstring(doc.read("word/document.xml"))
        paper = root.find(".//"+w+"pgSz")
        size = ("10320", "12940") if q["paper"] == "original" else ("11906", "16838")
        require(paper is not None and (paper.get(w+"w"), paper.get(w+"h")) == size, "请示纸张尺寸不符")
        header = "".join(ET.fromstring(doc.read("word/header1.xml")).itertext())
        year = q["year"] or d["date"][:4]
        seq = q["serial"].zfill(3) if q["serial"] else "___"
        number = d["number"].strip() or d["dept"].strip() + q["project"].strip() + f"[{year}]{seq}号"
        require(compact(number) == compact(header), "请示文号不符")
        require(sum(n.startswith("word/media/") for n in doc.namelist()) == int(d["branding"]), "请示标识数量不符")
        signature = list(root.iter(w+"p"))[-1]
        alignment = signature.find(".//"+w+"jc")
        require(alignment is not None and alignment.get(w+"val") == "center" and
                signature.find(".//"+w+"keepLines") is not None, "请示落款缺少居中或同页保护")
        expected = [d["issuer"], d["dept"], q["center"].strip() or q["project"].strip()+"客户服务中心"]
        if d["showDate"]:
            y, month, day = map(int, d["date"].split("-"))
            expected.append(f"{y}年{month}月{day}日")
        actual = [""]
        for el in signature.iter():
            if el.tag == w+"br":
                actual.append("")
            if el.tag == w+"t":
                actual[-1] += el.text or ""
        require([compact(t) for t in actual] == [compact(t) for t in expected if t.strip()], "请示落款顺序或内容错误")
        fields += [d["to"].rstrip("：:"), q["terms"], q["decision"], d["closing"], d["attachments"]]
    if job:
        require("word/numbering.xml" in doc.namelist(), "缺少板块编号")
        fields += [v for group in job["areas"] for v in (group["name"], group["progress"])]
        if job["keepSource"]:
            fields.append(job["source"])
        else:
            for k, label in [("total", "累计"), ("closed", "已完成整改闭环销项")]:
                total = sum(int(group[k]) for group in job["areas"])
                require(f"{label}{total}项" in contents, "汇总数量错误")
    for row in d["rows"]:
        fields.extend(row)
    for value in fields:
        for line in value.splitlines():
            piece = compact(re.sub(r"^#{1,3}\s+", "", line.strip()))
            if job:
                piece = re.sub(r"^(?:>|[0-9]{1,4}[.．、](?!\d))", "", piece)
            require(piece in contents, "文书内容与草稿不符")
    require(("word/footer1.xml" in doc.namelist()) == (d["pageStyle"] != "none"), "页脚开关不符")
    if d["pageStyle"] != "none":
        footer = doc.read("word/footer1.xml")
        require(b" PAGE " in footer and ((b" NUMPAGES " in footer) == (d["pageStyle"] == "total" and d.get("contract", {}).get("type") != "service")), "页码域错误")
    return d["kind"]


def verify(folder):
    d = json.loads((folder / "draft.json").read_text(encoding="utf-8"))
    with ZipFile(folder / "letter.docx") as doc:
        if doc.testzip():
            raise ValueError("DOCX 校验失败")
        for part in doc.namelist():
            if part.endswith((".xml", ".rels")):
                ET.fromstring(doc.read(part))
        text = "".join(ET.fromstring(doc.read("word/document.xml")).itertext())
        if len([n for n in doc.namelist() if n.endswith(".odttf")]) != 2 * int(d["embed"]):
            raise ValueError("内嵌字体数量不符")
        if d.get("format") == "project-document/v1":
            return verify_project(d, doc, text)
        number = "-".join([d["stem"].rstrip("-"), d["numberYear"] or d["date"][:4],
                           (d["numberMonth"] or d["date"][5:7]).zfill(2), d["seq"].zfill(3) if d["seq"] else "___"])
        for fragment in [number, d["to"].strip().removeprefix("致：").rstrip("：:"), *d["body"].splitlines()]:
            if fragment.strip() not in text:
                raise ValueError("正文或表头与草稿不符")
        if not all(tag in doc.read("word/footer1.xml") for tag in [b" PAGE ", b" NUMPAGES "]):
            raise ValueError("缺失页码")
        if len([name for name in doc.namelist() if name.startswith("word/media/")]) != 1+sum(len(b["pics"]) for b in d["blocks"]):
            raise ValueError("图片数量不符")
    return number


if __name__ == "__main__":
    print(verify(Path(sys.argv[1])))
