"""Verify a directory produced by the cloud letter skill without needing Office."""
from base64 import b64decode
import json
import re
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile


def verify_daily(q, doc):
    """Check actual paragraph order, placeholders and every business value against the saved draft."""
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    root = ET.fromstring(doc.read("word/document.xml"))
    tables = list(root.iter(w+"tbl"))
    if len(tables)!=int(bool(q.get("workRates"))):
        raise ValueError("日报单位工种表缺失或多余")
    paragraphs = list(root.iter(w+"p"))
    lines = ["".join(t.text or "" for t in p.iter(w+"t")) for p in paragraphs]

    def paragraph(i, keys):
        # Read all runs of each paragraph. A renamed category must not pass
        # merely because the sequence of numbers happened to stay the same.
        forms={
            "一": "户内问题累计涉及{}户、{}条，累计正式销项{}条，尚未销项{}条，整体销项率{}。按户统计，已整户销项{}户，未整户销项{}户。",
            "二": "今日新增问题{}条，收到{}家施工单位返单，共{}条。物业现场复查{}条，其中通过并销项{}条，未通过退回返修{}条。",
            "三": "尚未销项的事项中，未安排整改{}条，已安排但未返单{}条，已返单待复查{}条，复查未通过待返修{}条。按每条问题的当前状态统计，不重复计入。",
            "四": "加急整改涉及{}户、{}条，累计正式销项{}条，尚未销项{}条，其中今日销项{}条。目前仍有{}户因整改影响收房、装修或入住。加急事项已计入总体数据，不另行累加。",
            "next": "下一工作日计划跟进整改{}条、现场复查{}条。请施工单位负责人及地产专业工程师签字返单，物业按原点位复查，通过后销项，并向业主反馈进度。"
        }
        line = forms.get(i,forms["next"]).format(*(show(q,k) for k in keys.split()))
        if i=="一":
            if "salesAuto" not in q:
                line=line.replace("整体销项率","销项率")
            elif q["salesAuto"]:
                line+="总体按已售和未售合计。"
        take(line)

    from decimal import Decimal, ROUND_HALF_UP
    def measure(total, done):
        rest = percent = ""
        if total:
            n = int(total)
            if not n or done and int(done) > n:
                percent = "—"
            elif done:
                value = Decimal(done)*100/n
                percent = format(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP), "f").rstrip("0").rstrip(".")+"%"
            if done and int(done) <= n:
                rest = str(n-int(done))
        return rest, percent

    def tally(total, done):
        rest, percent = measure(total, done)
        return f"累计{total or '____'}条，正式销项{done or '____'}条，未销项{rest or '____'}条，销项率{percent or '____%'}。"

    def check_rate(prefix, total, closed, rest, rate):
        if measure(q.get(total,""),q.get(closed,"")) != (q.get(rest,""),q.get(rate,"")):
            raise ValueError(prefix+"未销项数或比率与原始数据不符")

    def breakdown():
        import unicodedata
        groups = (("sold","已售房源"),("unsold","未售房源"))
        if q.get("salesAuto") and all(q.get(p+k) for p,_ in groups for k in ("Total","Closed")):
            for key, suffix in (("total","Total"),("closed","Closed")):
                counts = [q.get(prefix+suffix,"") for prefix,_ in groups]
                if all(counts) and q[key] != str(sum(map(int,counts))):
                    raise ValueError("日报已售和未售数据与自动合计不符")
        if q.get("workRates") or any(q.get(prefix+part) for prefix,_ in groups for part in ("Total","Closed")):
            for prefix,name in groups:
                check_rate(name,prefix+"Total",prefix+"Closed",prefix+"Open",prefix+"Rate")
                take(name+"："+tally(q[prefix+"Total"],q[prefix+"Closed"]))
        if not q.get("workRates"):
            return
        # A multi-row table repeats its header on later pages. Check both
        # the order in the report and the row/column boundaries in Word.
        take("各施工单位及工种销项情况（单位为条，不重复计入总体）")
        expected = [["序号","施工单位","工种","累计问题","正式销项","未销项","销项率"]]
        def row(index,company,trade,total,closed):
            rest, percent = measure(total,closed)
            expected.append([index,company,trade,total or "____",closed or "____",rest or "____",percent or "____%"])
        def key(s):
            return "".join(unicodedata.normalize("NFKC",s).lower().split())
        companies = {}
        for i,r in enumerate(q["workRates"],1):
            row(str(i),show(r,"company",8),show(r,"trade",6),r["total"],r["closed"])
            if key(r["company"]):
                companies.setdefault(key(r["company"]),[]).append(r)
        for rows in companies.values():
            trades = {key(r["trade"]) for r in rows}
            if len(rows)<2 or "" in trades or len(trades)!=len(rows) or not all(measure(r["total"],r["closed"])[0] for r in rows):
                continue
            amounts = [str(sum(int(r[k]) for r in rows)) for k in ("total","closed")]
            row("小计",rows[0]["company"],"—",*amounts)
        actual=[["".join(t.text or "" for t in c.iter(w+"t")) for c in tr.findall(w+"tc")]
                for tr in tables[0].findall(w+"tr")]
        if actual!=expected or tables[0].find("./"+w+"tr/"+w+"trPr/"+w+"tblHeader") is None:
            raise ValueError("日报单位工种、销项率、小计或重复表头不符")
        for cells in expected:
            for cell in cells:
                take(cell)
        take("")  # Spacing paragraph emitted after a Word grid.

    def urgent_rates():
        if not q.get("workRates") and not any(q.get(k) for k in ("urgentTotal","urgentClosed","urgentHomes","urgentFull")):
            return
        if "urgentRate" not in q and "urgentHomeRate" not in q:
            return  # Earlier saved reports have no additional rate paragraph.
        check_rate("加急问题","urgentTotal","urgentClosed","urgentOpen","urgentRate")
        check_rate("加急户","urgentHomes","urgentFull","urgentPartial","urgentHomeRate")
        take(f"加急销项率{q['urgentRate'] or '____%'}。按加急户统计，已整户销项{show(q,'urgentFull')}户，"
             f"未整户销项{show(q,'urgentPartial')}户，加急销户率{q['urgentHomeRate'] or '____%'}。")

    percent = measure(q["total"],q["closed"])[1]
    check_rate("整体","total","closed","open","rate")
    if measure(q["homes"],q["full"])[0] != q["partial"]:
        raise ValueError("日报未整户销项户数不符")
    if measure(q["urgentTotal"],q["urgentClosed"])[0] != q["urgentOpen"]:
        raise ValueError("日报加急未销项条数不符")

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
    def details():
        import unicodedata
        units = q.get("urgentUnits")
        if units == []:
            take("当前无加急户待整改。")
        elif units:
            ids, identified = set(), True
            for row in units:
                key = re.sub(r"\s+", "", unicodedata.normalize("NFKC", row["room"])).lower()
                key = re.sub(r"-+", "-", re.sub(r"幢|栋|号楼|单元|[~～—－#]", "-", key)).removesuffix("室")
                if key.strip("-_"):
                    ids.add(key)
                else:
                    identified = False
            homes = str(len(ids)) if identified else "____"
            total = "____"
            if homes != "____" and len(ids) == len(units) and all(r["count"] for r in units):
                total = str(sum(int(r["count"]) for r in units))
            take(f"加急户主要未整改内容（共{homes}户、{total}条）：")
            for i, r in enumerate(units, 1):
                take(f"{i}. {show(r,'room',8)}（{show(r,'count')}条）：{show(r,'pending',34)}")
        if q.get("trades"):
            take("五、分专业整改进度")
            for i, r in enumerate(q["trades"], 1):
                empty = not any(r[k] for k in ("area", "pending", "progress", "count"))
                area = "｜"+show(r,"area",12) if empty or r["area"] else ""
                take(f"{i}. {show(r,'trade',8)}（{show(r,'count')}条）{area}：{show(r,'pending',30)}")
                if empty or r["progress"]:
                    take("进展及下一步："+show(r,"progress",44))

    if q.get("trades"):
        groups[4:] = [("六、需地产协调的施工单位及原因", ""), ("七、下一步安排", "plan planCheck")]
    if q.get("omitCoordination"):
        if q["firms"]:
            raise ValueError("已填的地产协调事项未列入日报")
        groups[4:] = [(("六" if q.get("trades") else "五")+"、下一步安排","plan planCheck")]
    for heading, keys in groups:
        take(heading)
        if keys:
            paragraph(heading[0],keys)
            if heading.startswith("一、"):
                breakdown()
            if heading.startswith("四、"):
                urgent_rates()
                details()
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


def verify_photos(doc, root, pictures, letterhead=False):
    """Check each drawing against its own original, including shared media."""
    ids = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed"
    rels = {e.get("Id"): e.get("Target") for e in ET.fromstring(doc.read("word/_rels/document.xml.rels"))
            if e.get("Type", "").endswith("/image") and e.get("TargetMode", "Internal") == "Internal"}
    targets = [rels.get(v.get(ids), "") for v in root.iter("{http://schemas.openxmlformats.org/drawingml/2006/main}blip")]
    if len(targets) != len(pictures) + int(letterhead):
        raise ValueError("图片数量不符")
    for i, path in enumerate(targets):
        if not re.fullmatch(r"media/image\d+\.(?:png|jpeg)", path) or "word/"+path not in doc.namelist():
            raise ValueError("缺少图片原件")
        if i == 0 and letterhead:
            continue
        image = pictures[i - int(letterhead)]["url"].partition(",")[2]
        if doc.read("word/"+path) != b64decode(image, validate=True):
            raise ValueError("照片内容或排列顺序不符")


def verify_assessment(d, doc, root, require, compact):
    """Compare each printed copy against the draft, including the blank signing space."""
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    kind, q = d["kind"], d["sheet"]
    warning = kind == "警告通知书"
    def visible(p):
        return "".join(("\n" if t.tag == w+"br" else t.text or "") for t in p.iter() if t.tag in (w+"t",w+"br"))
    head = ET.fromstring(doc.read("word/header1.xml"))
    effective = "25-07-01" if warning else q["effectiveOn"] or "_"*12
    code = "JL-RS-50" if warning else q["formNumber"].strip() or "_"*12
    require(d["recordCode"] == ("JL-RS-50" if warning else ""), "表号与模板不符")
    require([visible(p) for p in head.iter(w+"p")] == ["生效时间："+effective, "文件编号："+code], "表单页眉不符")
    require(len(list(head.iter(w+"drawing"))) == int(d["branding"]), "表单标识数量不符")
    day = "{}年{}月{}日".format(*map(int,q["day"].split("-"))) if q["day"] else "年月日"
    info = ["部门",q["department"].strip(),"员工姓名",q["employee"].strip(),
            "职位",q["position"].strip(),"工号",q["employeeId"].strip()]
    if warning:
        options = ("首次","严重","最后")
        require(q["level"] in ("",*options) and re.fullmatch(r"(?:[1-9]\d{0,2})?",q["times"]), "警告等级或次数无效")
        result = "　".join(name+"（"+("√" if q["level"] == name else "　")+"）" for name in options)
        result += "　警告 "+(q["times"] or "______")+" 次"
        note = "本人同意以上的处罚结果，对此无疑义，并将在日后工作中自觉遵守公司的各项管理规定。"
    else:
        result, note = q["result"], "员工意见："+q["comment"]
    expected = [info, ["违纪行为详述" if warning else "考核事项详述", q["detail"]],
                ["处罚依据" if warning else "考核依据", q["basis"]],
                ["处罚结果" if warning else "考核结果", result], [note+"\n员工签名："]]
    blocks = [e for e in root.find(w+"body") if e.tag != w+"sectPr"]
    def take(tag):
        require(blocks and blocks[0].tag == w+tag, "存根、回执结构或联次错误")
        return blocks.pop(0)
    for i, label in enumerate(("存根","回执")):
        if i and len(blocks) == 5:
            require(visible(take("p")) == "…"*39, "裁切线已变更")
        require(compact(visible(take("p"))) == kind, label+"标题不符")
        require(compact(visible(take("p"))) == "（"+label+"）日期："+day, label+"日期不符")
        table = take("tbl")
        actual = [["\n".join(visible(p) for p in cell.findall(w+"p")) for cell in row.findall(w+"tc")]
                  for row in table.findall(w+"tr")]
        require(actual == expected, label+"的人员、事项、依据、结果或签字区与草稿不符")
        require(compact(visible(take("p"))) == "制表："+compact(q["maker"])+"考核：审批：", label+"签批栏与草稿不符")
    require(not blocks, "双联表存在多余内容")


def verify_sheet(d, doc, contents, require, compact):
    """Verify visible text, photo count and placement of resident signatures."""
    q, kind = d["sheet"], d["kind"]
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    root = ET.fromstring(doc.read("word/document.xml"))
    verify_photos(doc, root, q.get("photos", []))
    if kind in ("考核单", "警告通知书"):
        return verify_assessment(d, doc, root, require, compact)
    if d["recordCode"]:
        header = "".join(ET.fromstring(doc.read("word/header1.xml")).itertext())
        require(d["recordCode"] in header and kind in header, "表单名称或编号不符")
        require(bool(list(root.iter(w+"tbl"))), "缺少原生 Word 表格")
    elif kind == "约谈记录表":
        header = ET.fromstring(doc.read("word/header1.xml"))
        title = q["headline"].strip() or q["project"].strip() + kind
        require(title in "".join(header.itertext()), "约谈页眉标题与草稿不符")
        require(bool(list(header.iter(w+"drawing"))) == d["branding"], "约谈标识选项不符")
        if q["effectiveOn"]:
            require("生效时间：" + q["effectiveOn"] in "".join(header.itertext()), "表单生效日期不符")
        tables = list(root.iter(w+"tbl"))
        require(bool(tables), "约谈缺少 Word 表格")
        for n, table in enumerate(tables):
            rows = table.findall(w+"tr")
            last = n == len(tables)-1
            require(len(rows) == 4 + int(last), "约谈表格或签字栏行数不符")
            names = [compact("".join(c.itertext())) for r in rows[:3] for c in r.findall(w+"tc")[::2]]
            require(names == ["会议时间", "会议地点", "会议名称", "会议形式", "主持人", "记录人"], "约谈表头不完整")
            require(len(rows[3].findall(w+"tc")) == 1, "会议内容应为通栏")
            if last:
                sign = [compact("".join(c.itertext())) for c in rows[4].findall(w+"tc")]
                require(sign == ["被约谈方（签字或盖章）日期：年月日", "约谈方（签字或盖章）日期：年月日"], "签署区与空白手签栏不符")
        fields = {}
        for paragraph in root.iter(w+"p"):
            start = paragraph.find(w+"bookmarkStart")
            if start is None:
                continue
            part = re.fullmatch(r"LA_talk_n\d+([CF])([a-zA-Z0-9]+)", start.get(w+"name", ""))
            if part:
                value = "".join(paragraph.itertext()).partition("：")[2]
                k = part.group(2)
                require((part.group(1) == "C") == (k in fields), "约谈续页不完整")
                fields[k] = fields.get(k, "") + compact(value)
        for k in ("project", "organizer", "target", "attendees", "background", "disposition", "feedback", "reviewer", "notes", "attachment"):
            require(fields.get(k, "") == compact(q[k]), "约谈字段与草稿不符 " + k)
        for i, item in enumerate(q["entries"]):
            for k, value in item.items():
                require(fields.get(f"r{i}{k}", "") == compact(value), "逐项约谈记录不完整")
        for k in ("day", "feedbackBy"):
            if q[k]:
                require("{}年{}月{}日".format(*map(int, q[k].split("-"))) in contents, "会议或反馈日期不符")
        for k in ("time", "venue", "subject", "mode", "host", "recorder"):
            require(compact(q[k]) in contents, "会议表头与草稿不符")
    elif kind in ("每周电梯安全排查报告", "每月安全调度会议纪要", "电梯月度维保安排表"):
        tables = list(root.iter(w+"tbl"))
        require(bool(tables), "电梯表单缺少原生 Word 表格")
        if kind == "每周电梯安全排查报告":
            require(kind in contents and len(list(root.iter(w+"tr"))) == 6, "周排查表缺行")
            require(contents.count("签名") == 2 and contents.count("☑") == int(bool(q["evaluation"])), "评价或手签栏不符")
        elif kind == "每月安全调度会议纪要":
            require(kind in contents and len(list(root.iter(w+"tr"))) == 5 and "附件材料" in contents, "月调度表缺行")
            require(all(str(i)+"." in contents for i in range(1,7)), "六项会议议题不完整")
        else:
            require("word/media/paper.svg" in doc.namelist() and "word/media/image1.png" in doc.namelist(), "缺少矢量底图或兼容底图")
            require(all(k in contents for k in ["工作时间","维保电梯区域","保养人","本月维保次数","备注"]), "维保表头不完整")
    elif kind == "工作报事单":
        require(all(s in contents for s in [kind, "一、现场情况及报事原因", "二、拟实施内容", "三、现场核实及报价", "四、完工检查"]), "报事单标题或小节不完整")
    else:
        titles = {"电梯保养通知": "关于电梯例行保养的通知", "节假日装修停工通知": "假期禁止施工温馨通知"}
        paragraphs = list(root.iter(w+"p"))
        require((q.get("headline", "").strip() or titles.get(kind, kind)) in "".join(paragraphs[0].itertext()), "业主通知标题不符")
        require(paragraphs[-2].find(w+"pPr/"+w+"keepNext") is not None, "通知落款未绑定日期")
        require("".join(paragraphs[-2].itertext()) == (q["issuer"].strip() or "________"), "通知署名不符")
        stamp = "{}年{}月{}日".format(*map(int, q["issued"].split("-"))) if q["issued"] else "____年__月__日"
        require("".join(paragraphs[-1].itertext()) == stamp, "通知发布日期不符")
        if "reserve" in q:
            require(("每单元保留一部" in contents) == (q["reserve"] == "one" or "每单元保留一部" in q["access"]), "电梯通行安排不符")
        if "bait" in q:
            require(("园区隐蔽点位已投放" in contents) == (q["bait"] == "yes" and q["phase"] == "done"), "消杀投放状态不符")
        for k, v in q.items():
            if k == "itemOrder" or (k.startswith("item") and q.get("show"+k[4:]) == "no"):
                continue
            if k in ("schedule", "issuer", "salutation", "place", "company", "phone", "range", "site", "room", "start", "end", "intro", "thanks", "blessing", "access", "cooperate", "cleanup") or k.startswith("item"):
                require(re.sub(r"\s+", "", v) in contents, "业主通知缺少字段 " + k)


def verify_contract(d, doc, contents, require):
    """Verify the saved quote, printed price, payment split and signature block."""
    from decimal import Decimal, ROUND_HALF_UP
    q = d["contract"]
    kind = q["type"]
    def compact(value):
        return re.sub(r"\s+", "", value)

    def money(value):
        return format(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP), "f") if value is not None else "_" * 10

    def amount(value):
        return Decimal(value) if value else None

    def cents(value):
        return Decimal(money(value))

    base = Decimal("100")
    gross = net = None
    tax = amount(q["tax"])
    for key, name in (("a", "甲方"), ("b", "乙方")):
        party = q[key]
        require(name + "：" + (compact(party["name"]) or "_" * 28) in contents, "合同签约方不符")
        require(name + "（盖章）：" in contents, "合同签署栏缺失")
        for field in ("code", "address", "rep", "contact", "phone", "account", "bank"):
            require(compact(party[field]) in contents, "合同单位资料未写入")
    require("（以下无正文）" in contents and contents.count("授权代表：") >= 2, "合同末尾不完整")
    header = "".join(ET.fromstring(doc.read("word/header1.xml")).itertext())
    require("费用合同" in header, "合同页眉不符")
    for value in (q["number"], q["project"], q["extra"], q["attachments"], *q["terms"].values()):
        for line in value.splitlines():
            require(compact(line) in contents, "合同资料或条款未写入")
    if kind == "service":
        require(all(name in contents for name in ("地下室集水井：", "报价合计", "附件一", "清掏频次及工作要求")), "年度清掏明细不完整")
        charges = []
        for row in q["quotes"]:
            item = amount(row["price"])
            if row["mode"] == "unit":
                item = item * int(row["count"]) * int(row["times"]) if item is not None and row["count"] and row["times"] else None
            require(compact(row["label"]) in contents, "报价行缺失")
            charges.append(item)
        if q["sumpScope"] == "yes" and q["sumpPrice"] == "extra":
            charges.append(amount(q["sumpFee"]))
        agreed = q["sumpScope"] == "no" or (q["sumpScope"] == "yes" and q["sumpPrice"])
        if agreed and None not in charges:
            gross = sum(charges)
            if q["instalments"]:
                n = int(q["instalments"])
                part = gross // Decimal("0.01") // n / base
                require("支付" + money(part) + "元" in contents and "支付" + money(gross - part * (n-1)) + "元" in contents, "合同分期合计不符")
    elif kind == "sump":
        if q["qty"] and q["unit"] and q["basis"]:
            total = int(q["qty"]) * Decimal(q["unit"])
            if q["basis"] == "net":
                net = total
                if tax is not None:
                    gross = net + cents(net * tax / base)
            else:
                gross = total
    elif kind == "pump":
        gross = amount(q["gross"])
        first = paid = None
        if gross is not None:
            if q["firstRate"]:
                first = cents(gross * Decimal(q["firstRate"]) / base)
                require("金额为" + money(first) + "元" in contents, "水泵首款不符")
            if q["paidTo"]:
                paid = cents(gross * Decimal(q["paidTo"]) / base)
                require("累计金额为" + money(paid) + "元" in contents and "金额为" + money(gross-paid) + "元" in contents, "累计支付或质保金不符")
                if first is not None:
                    require("本次应付" + money(paid-first) + "元" in contents, "应付差额不符")
    else:
        raise ValueError("未识别的合同类型")
    if net is None and gross is not None and tax is not None:
        net = cents(gross * base / (base + tax))
    vat = gross - net if gross is not None and net is not None else None
    expected = f"小写￥{money(gross)}），税率{q['tax'] or '____'}%，不含税金额{money(net)}元，税额{money(vat)}元。"
    require(expected in contents, "合同总价或税额与计价资料不一致")


def _relationships(doc, name):
    pkg = "{http://schemas.openxmlformats.org/package/2006/relationships}"
    links = ET.fromstring(doc.read("word/_rels/"+name+".xml.rels"))
    if (links.tag != pkg+"Relationships" or len({item.get("Id") for item in links}) != len(links)
            or any(item.tag != pkg+"Relationship" or not item.get("Id") for item in links)):
        raise ValueError("文档部件关系无效")
    return links


def verify_notice_header(d, doc, root, require):
    """Follow the actual section and header bindings, including SVG alternatives."""
    from hashlib import sha256
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    r = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
    wp = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}"
    a = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    svg = "{http://schemas.microsoft.com/office/drawing/2016/SVG/main}"
    # Raster and vector copies of the two built-in marks, in display order.
    builtin = {
        "north": ("6960fa029233a20ff4cbfc8abbac31d2dfc2b1e8f445f580a35babf2e55e5317",
                  "aed8c47fc5ec9d72f35c089f1a0f41c4c4e7d06602f7d4d099d20e90056e854d"),
        "key": ("4e26ca2ba73b5f2ae02cdb4943f1cd8787a3e586dbd989c3795ec2aac74f01b1",
                "94477069ea3900d851b575b8ee7af76f94038b71c5a94147d85cdf3b7522b5ff"),
    }
    label = "通知页眉标识"
    logos = d["noticeLogos"]
    require(isinstance(logos, dict) and set(logos) == {"left", "right"} and type(d["branding"]) is bool, label)
    expected = [(s, logos[s]) for s in ("left", "right") if d["branding"] and logos[s] != "none"]
    sections = list(root.iter(w+"headerReference"))
    refs = _relationships(doc, "document")
    headers = [rel for rel in refs if rel.get("Type") == r[1:-1]+"/header"]
    photos = {rel.get("Id"): "word/"+rel.get("Target", "") for rel in refs if rel.get("Type") == r[1:-1]+"/image"}
    unused = {name for name in doc.namelist() if name.startswith("word/media/")}
    body_images = list(root.iter(a+"blip"))
    require(len(body_images) == len(d.get("sheet", {}).get("photos", [])), label+"与正文图片不符")
    for node in body_images:
        unused.discard(photos.get(node.get(r+"embed")))
    parts = [key for key in doc.namelist() if re.fullmatch(r"word/header\d*\.xml", key)]
    require(len(sections) == len(headers) == len(parts) == int(bool(expected)), label+"数量不符")
    if not expected:
        require("word/_rels/header1.xml.rels" not in doc.namelist() and not unused, label+"应隐藏")
        return
    ref, rel = sections[0], headers[0]
    require(root.find(w+"body/"+w+"sectPr/"+w+"headerReference") is ref and ref.get(w+"type") == "default"
            and root.find(w+"body/"+w+"sectPr/"+w+"titlePg") is None
            and ref.get(r+"id") == rel.get("Id") and not rel.get("TargetMode") and rel.get("Target") == "header1.xml"
            and parts == ["word/header1.xml"] and "word/_rels/header1.xml.rels" in doc.namelist(), label+"引用错误")
    head = ET.fromstring(doc.read(parts[0]))
    links = {item.get("Id"): item for item in _relationships(doc, "header1")}
    used = set()

    def image(node, suffix):
        rid = node.get(r+"embed")
        rel = links.get(rid)
        require(rel is not None and rel.get("Type") == r[1:-1]+"/image" and not rel.get("TargetMode")
                and not node.get(r+"link") and re.fullmatch(r"media/[\w-]+\."+suffix, rel.get("Target", "")), label+"图片关系错误")
        used.add(rid)
        part = "word/"+rel.get("Target")
        require(part in doc.namelist(), label+"图片缺失")
        unused.discard(part)
        return doc.read(part)

    anchors = head.findall(w+"p/"+w+"r/"+w+"drawing/"+wp+"anchor")
    require(head.tag == w+"hdr" and len(anchors) == len(expected) == len(list(head.iter(a+"blip")))
            and len(list(head.iter(w+"drawing"))) == len(expected) and not list(head.iter(w+"vanish")), label+"图形异常")
    for anchor, (side, value) in zip(anchors, expected):
        pos = anchor.find(wp+"positionH")
        props = anchor.find(wp+"docPr")
        require(len(anchor.findall(wp+"positionH")) == 1 and pos.get("relativeFrom") == "margin" and pos.findtext(wp+"align") == side
                and props is not None and props.get("hidden") not in ("1", "true", "on"), label+"位置错误")
        blips = list(anchor.iter(a+"blip"))
        require(len(blips) == 1, label+"图片数量不符")
        png = image(blips[0], "png")
        vectors = list(blips[0].iter(svg+"svgBlip"))
        require(len(vectors) == len(list(anchor.iter(svg+"svgBlip"))), label+"矢量引用异常")
        if isinstance(value, dict):
            prefix = "data:image/png;base64,"
            require(not vectors and isinstance(value.get("url"), str) and value["url"].startswith(prefix)
                    and png == b64decode(value["url"][len(prefix):], validate=True)
                    and png.startswith(b"\x89PNG\r\n\x1a\n") and len(png) >= 57
                    and int.from_bytes(png[16:20], "big") == value.get("w")
                    and int.from_bytes(png[20:24], "big") == value.get("h"), label+"自选图片不符")
        else:
            require(isinstance(value, str) and value in builtin and len(vectors) == 1 and
                    (sha256(png).hexdigest(), sha256(image(vectors[0], "svg")).hexdigest()) == builtin[value],
                    label+"内置图片不符")
    require(used == set(links) and not unused, label+"多余引用或残留图片")


def verify_group_report(d, doc, root, require):
    """Recompute the totals from the draft, independently of the JS renderer."""
    from decimal import Decimal, ROUND_HALF_UP
    import unicodedata

    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    q = d["handover"]
    require(q.get("edition") == "group" and len(q["systems"]) == 13, "集团版专项数不符")
    title = (q["project"].strip() or "______")
    day = (q["month"] or "__")+"月"+(q["day"] or "__")+"日"
    require(d["title"] == title+day+d["kind"], "集团版归档标题不符")

    def visible(p):
        return "".join(t.text or "" for t in p.iter(w+"t"))

    def part(name):
        rel_id = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
        refs = list(root.iter(w+name+"Reference"))
        links = ET.fromstring(doc.read("word/_rels/document.xml.rels"))
        require(len(refs) == 1 and [r.get("Target") for r in links if r.get("Id") == refs[0].get(rel_id)
                and r.get("Type", "").endswith("/"+name) and not r.get("TargetMode")] == [name+"1.xml"],
                "集团版页眉或页脚引用不符")
        return ET.fromstring(doc.read("word/"+name+"1.xml"))

    require(visible(part("header")) == title+"  /  "+day+"整改进度", "集团版项目或页眉日期不符")
    if d["pageStyle"] != "none":
        foot = part("footer")
        department = q["department"].strip()
        fields = [t.text.split()[0] for t in foot.iter(w+"instrText") if (t.text or "").strip()]
        suffix = {"single": "1", "total": "第 1 页 共 1 页", "dash": "— 1 —"}[d["pageStyle"]]
        require(fields == (["PAGE", "NUMPAGES"] if d["pageStyle"] == "total" else ["PAGE"]) and
                visible(foot) == (department+"  |  " if department else "")+suffix, "集团版部门或页码不符")
    else:
        require(not list(root.iter(w+"footerReference")), "集团版不应有页脚")

    def show(s):
        return str(s) if s != "" else "____"

    def number(s, unit):
        return re.sub(r"\B(?=(\d{3})+(?!\d))", ",", show(s))+unit

    def percent(a, n):
        if a == "" or n == "" or int(a) > int(n):
            return "____"
        if not int(n):
            return "—"
        return str((Decimal(a)*100/Decimal(n)).quantize(Decimal(".1"), rounding=ROUND_HALF_UP))+"%"

    totals = [["统计口径", "累计", "已销项", "未销项", "销项率"]]
    remaining = {}
    for name, key, done, unit in (("全部问题", "total", "closed", "条"), ("涉及房屋", "homes", "full", "户"),
                                   ("加急问题", "urgentTotal", "urgentClosed", "条"), ("加急房屋", "urgentHomes", "urgentFull", "户")):
        a, b = q[key], q[done]
        left = str(int(a)-int(b)) if a and b and int(a) >= int(b) else ""
        remaining[key] = left
        totals.append([name, number(a, unit), number(b, unit), number(left, unit), percent(b, a)])
    points = [[show(r["location"]), show(r["result"])] for r in q["points"] if r["location"].strip() or r["result"].strip()]
    tests = [["楼栋/点位", "测试情况"]]+(points or [["____", "____________"]])
    tables = [[[visible(c) for c in r.findall(w+"tc")] for r in t.findall(w+"tr")] for t in root.iter(w+"tbl")]
    require(tables == [totals, tests], "集团版四组统计或五方通话测试表不符")

    def distribution(k):
        base = remaining["urgentTotal" if k == "priority" else "total"]
        entries, identities, count = [], set(), 0
        complete = True
        for row in q[k]:
            name, n = row["name"].strip(), row["count"]
            if not name and not n:
                continue
            if k == "buildings" and re.fullmatch("[0-9]+", name):
                name += "栋"
            ident = re.sub(r"\s+", "", unicodedata.normalize("NFKC", name)).lower()
            if not ident or not n or ident in identities:
                complete = False
            identities.add(ident)
            count += int(n or 0)
            entries.append(show(name)+show(n)+"条")
        if not entries:
            return ""
        total = str(count) if complete and (not base or count <= int(base)) else ""
        scope = {"companies": "占未销项", "buildings": "占", "priority": "占"+show(base)+"条的"}[k]
        note = q[k+"Note"].strip()
        return ("、".join(entries)+"，"+("" if k == "companies" else "按分项")+"合计"+show(total)+"条，"+
                scope+percent(total, base)+("（"+note+"）" if note else "")+"。")

    body = root.find(w+"body")
    paras = [visible(p) for p in body.findall(w+"p") if visible(p)]
    expected = [title+"承接查验及整改进度汇报", "截至"+day+"  |  集团领导汇报及施工单位跟进版", "一、户内整改总体进度"]
    def label(name, s):
        lines = [line for line in s.strip().split("\n") if line]
        if name and lines:
            lines[0] = name+"："+lines[0]
        expected.extend(lines)

    label("今日进展", "当日新增{}条；{}家施工单位返单{}条，复查通过{}条、退回{}条；其中加急销项{}条。".format(
        *(show(q[k]) for k in ("added", "returnedFirms", "returned", "passed", "failed", "urgentToday"))))
    label("需重点协调", "仍有"+show(q["affected"])+"户因整改影响收房、装修或入住"+("，"+q["focus"] if q["focus"].strip() else "。"))
    expected.extend(["加急数据已包含在总体统计中，不重复累加。房屋销项指整户销项。", "二、整改重点及施工单位"])
    label("剩余问题集中", distribution("companies")+distribution("buildings") or "____")
    label("加急未销项", distribution("priority") or "____")
    label("跟进要求", show(q["follow"]))
    expected.append("三、集团需优先协调事项")
    label("安全功能", show(q["safety"]))
    label("配套完善", show(q["support"]))
    label("", "下一工作日计划跟进"+show(q["plan"])+"条"+("，"+q["planNote"] if q["planNote"].strip() else "。"))
    chapters = {0:"消防及供配电", 2:"电梯", 4:"弱电及智能化", 6:"给排水、燃气及地坪", 9:"园区及资料移交"}
    starts = [visible(p) for p in body.findall(w+"p") if p.find(w+"pPr/"+w+"pageBreakBefore") is not None]
    require(starts == ["公区整改专项："+v for v in chapters.values()], "集团版专项换页或次序不符")
    topics = ("消防系统", "供配电系统", "电梯运行及装饰问题", "电梯五方通话", "监控室及视频监控", "门禁及通信网络",
              "给排水系统", "燃气系统", "地下车库地坪漆", "园区通行管控", "景观水景系统", "地下车库交通安全设施", "承接查验资料移交")
    for i, item in enumerate(q["systems"]):
        if i in chapters:
            expected.append("公区整改专项："+chapters[i])
        expected.append(f"{i+1:02d}  "+(item["name"].strip() or topics[i])+("｜"+item["status"] if item["status"].strip() else ""))
        for key, caption in (("detail","存在问题"), ("metrics","现状数据"), ("impact","影响"), ("progress","当前进展"),
                             ("next","整改建议" if i == 9 else "整改要求"), ("contact","协调单位")):
            if item[key].strip() or key == "next" or (key == "detail" and i != 3):
                label(caption, show(item[key]))
        if i == 5:
            label("", q["networkNote"])
    label("后续重点", show(q["actions"]))
    label("说明", q["intro"])
    require(paras == expected, "集团版标题、日期、明细、次序或专项内容不符")


def verify_dispatch(d, doc, root, require):
    """Check the actual paragraph order, number and opt-in publication note."""
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    q = d["dispatch"]
    digits = str.maketrans("０１２３４５６７８９", "0123456789")
    year = q["year"].strip().translate(digits) or d["date"][:4]
    serial = q["serial"].strip().translate(digits).lstrip("0")
    number = q["prefix"].strip()+"〔"+year+"〕"+serial+"号"
    ps = root.findall(w+"body/"+w+"p")
    texts = ["".join(t.text or "" for t in p.iter(w+"t")) for p in ps]
    def field(p, key):
        return any(t.get(w+"val") == "LA.gov."+key for t in p.iter(w+"tag"))
    issues = [i for i,p in enumerate(ps) if field(p, "number")]
    titles = [i for i,p in enumerate(ps) if field(p, "title")]
    require(len(issues) == 1 and titles and texts.count(number) == 1, "发文字号缺失、重复或与草稿不符")
    at = issues[0]
    require(texts[at] == number, "发文字号与草稿不符")
    for i in [at, *titles]:
        align = ps[i].find(w+"pPr/"+w+"jc")
        require(align is not None and align.get(w+"val") == "center", "标题及文号应居中")
    red = d["layout"] == "red"
    require((ps[at].find(w+"pPr/"+w+"pBdr/"+w+"bottom") is not None) == red, "发文字号分隔线与版式不符")
    require((at == 1 and titles[0] == 2) if red else (titles[0] == 0 and at == titles[-1]+1), "标题与发文字号顺序不符")
    require(titles == list(range(titles[0], titles[-1]+1)), "标题行不连续")
    next_row = max(titles[-1], at)+1
    require(texts[next_row:next_row+1] == [d["to"].strip().rstrip("：:")+"："], "主送机关位置或标点不符")
    end = texts[-2] if q["note"] else texts[-1]
    require((texts[-1] == "（此件公开发布）") == q["note"], "公开附注与勾选状态不符")
    y, m, day = map(int, d["date"].split("-"))
    require(re.sub(r"\s", "", end) == re.sub(r"\s", "", d["issuer"]+d["dept"])+f"{y}年{m}月{day}日", "联合署名或成文日期不符")
    props = ET.fromstring(doc.read("docProps/custom.xml"))
    require([x[0].text for x in props if x.get("name") == "发文字号"] == [number], "文号属性不符")


def verify_project(d, doc, root):
    text = "".join(root.itertext())

    def require(condition, reason):
        if not condition:
            raise ValueError(reason)

    def compact(s):
        return re.sub(r"\s+", "", s)

    contents = compact(text)
    if d.get("kind") == "印发通知":
        verify_dispatch(d, doc, root, require)
    if "noticeLogos" in d and d.get("layout") != "minutes":
        verify_notice_header(d, doc, root, require)
    job = d.get("job")
    grouped = d.get("kind") == "工程整改进度汇报（集团版）"
    if grouped:
        verify_group_report(d, doc, root, require)
    fields = [("" if d.get("sheet") or grouped else d["title"]), d["body"], d["afterTable"], d["confirmation"]]
    if d.get("contract"):
        verify_contract(d, doc, contents, require)
    if d.get("sheet"):
        verify_sheet(d, doc, contents, require, compact)
    if d["layout"] in ("minutes", "brief"):
        fields += [d[k] for k in ("host", "recorder", "venue", "attendees", "excused", "theme")]
        if d["box"] != "none":
            require("会议签到区" in text, "缺少会议签到区域")
    else:
        fields += [d[k] for k in ("issuer", "dept", "contact", "scope", "period")]
    if d["layout"] == "minutes":
        header = "".join(ET.fromstring(doc.read("word/header1.xml")).itertext())
        require("会议内容记录" in header and d["recordCode"].strip() in header, "会议表页眉错误")
        require(sum(n.startswith("word/media/") and not n.endswith(".svg") for n in doc.namelist()) == 2 * d["branding"], "会议标识数目错误")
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
        paper = root.find(".//"+w+"pgSz")
        size = ("10320", "12940") if q["paper"] == "original" else ("11906", "16838")
        require(paper is not None and (paper.get(w+"w"), paper.get(w+"h")) == size, "请示纸张尺寸不符")
        header = "".join(ET.fromstring(doc.read("word/header1.xml")).itertext())
        year = q["year"] or d["date"][:4]
        seq = q["serial"].zfill(3) if q["serial"] else "___"
        number = d["number"].strip() or d["dept"].strip() + q["project"].strip() + f"[{year}]{seq}号"
        require(compact(number) == compact(header), "请示文号不符")
        require(sum(n.startswith("word/media/") and not n.endswith(".svg") for n in doc.namelist()) == int(d["branding"]), "请示标识数量不符")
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


# Trust only the source tree relative to this verifier, or its own cloud
# package's engine. The checked document never supplies a path or executable.
_LICENSED = {
    "Letter Fang": ("LetterFang.ttf", "f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e"),
    "Letter Song": ("Song.ttf", "bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef"),
}
_FALLBACK = {"Letter Fang": "仿宋_GB2312", "Letter Song": "宋体"}
_FAMILY = {"仿宋_GB2312": "FangSong_GB2312", "宋体": "SimSun", "方正启体简体": "FZQiTi-S14S",
           "楷体_GB2312": "KaiTi_GB2312", "华文中宋": "STZhongsong", "新宋体": "NSimSun"}
# Linux/OFD bundle also exports forText; its reviewed forDocument path is unchanged.
_SUBSET_JS = "ca3a0b0651bf22b55525c723b26e19753a4ba6eafeccba701d06520aa5556d69"
_SUBSET_WASM = "62415fe6bad92ef16f3e5d2dbed6c66a4adec7f5a59c6d27084811c92cce1ba5"


def _rebuild_subsets(files, requested, document):
    """Generate the publisher's subsets independently, comparing decoded sfnt bytes."""
    from hashlib import sha256
    import os
    import subprocess

    script = Path(__file__).resolve()
    cloud = script.parents[1] / "engine"
    base = cloud if cloud.exists() or cloud.is_symlink() else script.parents[3]

    def resource(name):
        p = base / name
        if p.resolve() != p or not p.is_file():
            raise ValueError("精简嵌字校验组件缺失或路径异常，请使用完整发行包")
        return p

    # Execute the very bytes whose digest was checked, never a second lookup
    # by require(). Git for Windows can check out JavaScript with CRLF endings.
    source = resource("src/font-subset.js").read_bytes().replace(b"\r\n", b"\n")
    if sha256(source).hexdigest() != _SUBSET_JS:
        raise ValueError("精简嵌字校验程序与发行版不符")
    names = sorted(requested)
    wasm = [str(resource("src/vendor/harfbuzz-subset.wasm")), _SUBSET_WASM]
    fonts = [[str(resource("fonts/" + _LICENSED[name][0])), _LICENSED[name][1]] for name in names]
    # Skip relative PATH entries and the input directory, including on
    # Windows where ordinary command lookup can prefer the current directory.
    node = None
    for directory in os.get_exec_path():
        if not Path(directory).is_absolute():
            continue
        candidate = (Path(directory) / ("node.exe" if os.name == "nt" else "node")).resolve()
        if document in candidate.parents or not candidate.is_file() or not os.access(candidate, os.X_OK):
            continue
        node = candidate
        break
    if node is None:
        raise ValueError("精简嵌字校验需要 Node.js 20 或更高版本，未能复核字库")
    # XML is a JSON value on stdin. Only verified, bundled fonts are passed
    # to HarfBuzz. Never load a font program supplied by the document.
    runner = source.decode("utf-8") + """
;(async()=>{
 const fs=require('node:fs'),sha=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
 const {files,wasm,fonts}=JSON.parse(fs.readFileSync(0,'utf8'));
 function pinned([path,digest]){
  const data=fs.readFileSync(path);
  if(sha(data)!==digest)throw Error();
  return data;
 }
 const reduce=await letterFontSubset.forDocument(files,()=>pinned(wasm));
 const hashes=fonts.map(font=>{
  const subset=reduce(pinned(font));
  if(!subset)throw Error();
  return sha(subset);
 });
 process.stdout.write(JSON.stringify(hashes));
})().catch(()=>{process.exitCode=1});
"""
    environment = {k: os.environ[k] for k in ("SystemRoot", "WINDIR") if k in os.environ}
    payload = json.dumps(dict(files=files, wasm=wasm, fonts=fonts), ensure_ascii=False).encode("utf-8")
    try:
        result = subprocess.run([str(node), "--input-type=commonjs", "-e", runner], input=payload,
                                cwd=base, env=environment, timeout=60, check=True, capture_output=True)
        hashes = json.loads(result.stdout)
    except (subprocess.SubprocessError, OSError, ValueError):
        raise ValueError("无法从已校验的发行字库重建精简嵌字，请检查离线组件和 Node.js") from None
    if not isinstance(hashes, list) or len(hashes) != len(names) or not all(
            isinstance(h, str) and re.fullmatch("[0-9a-f]{64}", h) for h in hashes):
        raise ValueError("精简嵌字校验结果不完整")
    return dict(zip(names, hashes))


def _font_usage(doc, w):
    """Collect the actual writer XML and the Unicode points assigned to each face."""
    import unicodedata

    files, used = [], {}
    total = 0
    styles = ET.fromstring(doc.read("word/styles.xml"))
    normal = next((style for style in styles.findall(w+"style")
                   if style.get(w+"type") == "paragraph" and style.get(w+"default") in ("1", "true", "on")), None)
    default = normal.find(w+"rPr/"+w+"rFonts") if normal is not None else None

    def retain(font, text):
        if not text:
            return
        for char in text:
            if char.isspace() or unicodedata.category(char) in ("Cf", "Cc") or 0xfe00 <= ord(char) <= 0xfe0f:
                continue
            if ord(char) < 128:
                slot = "ascii"
            elif 0x590 <= ord(char) <= 0x8ff:
                slot = "cs"
            elif unicodedata.east_asian_width(char) in ("W", "F") or 0x2000 <= ord(char) <= 0x206f:
                slot = "eastAsia"
            else:
                slot = "hAnsi"
            family = font.get(w+slot) if font is not None else None
            if not family and default is not None:
                family = default.get(w+slot)
            if family:
                used.setdefault(family, set()).add(ord(char))
            else:
                raise ValueError("正文或编号缺少可核验的字体声明")

    for part in doc.infolist():
        if not re.fullmatch(r"word/(?:document|header[0-9]+|footer[0-9]+|numbering)\.xml", part.filename):
            continue
        total += part.file_size
        if total > 64*1024*1024:
            raise ValueError("正文与页眉页脚过大，无法复核精简嵌字")
        raw = doc.read(part)
        if b"<!DOCTYPE" in raw or b"<!ENTITY" in raw:
            raise ValueError("精简嵌字不接受带外部声明的文档")
        root = ET.fromstring(raw)
        files.append([part.filename, raw.decode("utf-8")])
        for run in root.iter(w+"r"):
            font = run.find(w+"rPr/"+w+"rFonts")
            for text in run.findall(w+"t"):
                retain(font, text.text)
            for sym in run.findall(w+"sym"):
                family = sym.get(w+"font")
                if family:
                    used.setdefault(family, set()).add(int(sym.get(w+"char", ""), 16))
        for level in root.iter(w+"lvl"):
            value = level.find(w+"lvlText")
            if value is not None:
                retain(level.find(w+"rPr/"+w+"rFonts"), re.sub(r"%[1-9]", "0123456789", value.get(w+"val", "")))
    return files, used


def _checksum(data):
    """OpenType table checksum, zero-padded to 32-bit words."""
    from array import array
    aligned = len(data) & ~3
    words = array("I")
    words.frombytes(data[:aligned])
    if sys.byteorder != "big":
        words.byteswap()
    tail = int.from_bytes(bytes(data[aligned:]).ljust(4, b"\0"), "big")
    return (sum(words) + tail) & 0xffffffff


def _tables(data, family, subset):
    from struct import unpack_from
    raw = memoryview(data)
    count = int.from_bytes(raw[4:6], "big")
    first = 12 + 16*count
    if data[:4] != b"\x00\x01\x00\x00" or not 0 < count <= 1024 or first > len(raw):
        raise ValueError("无效的 TrueType 字体")
    tables, regions, checks = {}, [], {}
    for at in range(12, first, 16):
        tag, checksum, pos, size = unpack_from(">4sIII", raw, at)
        if tag in tables or pos < first or pos % 4 or pos+size > len(raw):
            raise ValueError("字体数据表重复或越界")
        tables[tag], checks[tag] = raw[pos:pos+size], checksum
        if size:
            regions.append((pos, pos+size))
    end = first
    for pos, stop in sorted(regions):
        if pos < end:
            raise ValueError("字体数据表重叠")
        end = stop
    required = {b"OS/2": 10, b"head": 54, b"name": 6, b"maxp": 6, b"cmap": 4, b"loca": 4, b"glyf": 1}
    if any(len(tables.get(tag, b"")) < length for tag, length in required.items()):
        raise ValueError("字体数据表或嵌入属性不完整")
    mask = unpack_from(">H", tables[b"OS/2"], 8)[0]
    if mask & 0x206:
        raise ValueError("所选字体不支持可编辑嵌入")
    if subset and mask & 0x100:
        raise ValueError("所选字体禁止精简嵌入")
    head = tables[b"head"]
    if head[12:16] != b"\x5f\x0f\x3c\xf5":
        raise ValueError("字体头无效")
    # The licensed faces have a stronger whole-file or rebuilt SHA-256
    # check below. Private fonts can be extracted from TTCs or user sources.
    if family not in _LICENSED:
        adjustment = unpack_from(">I", head, 8)[0]
        for tag, table in tables.items():
            checksum = _checksum(table) - (adjustment if tag == b"head" else 0)
            if (checksum & 0xffffffff) != checks[tag]:
                raise ValueError("个人字体数据表校验失败")
        if _checksum(raw) != 0xb1b0afba:
            raise ValueError("个人字体整体校验失败")
    name = tables[b"name"]
    _, records, strings = unpack_from(">HHH", name)
    if not 6+records*12 <= strings <= len(name):
        raise ValueError("字体名称表无效")
    families = set()
    for at in range(6, 6+records*12, 12):
        platform, _, _, kind, length, offset = unpack_from(">6H", name, at)
        if strings+offset+length > len(name):
            raise ValueError("字体名称越界")
        if kind in (1, 16) and platform in (0, 3):
            value = bytes(name[strings+offset:strings+offset+length]).decode("utf-16-be")
            families.add(value.strip().casefold())
    expected = {family.casefold(), _FAMILY.get(family, family).casefold()}
    if not families.intersection(expected):
        raise ValueError("字体家族与文稿声明不符")
    return tables


def _verify_glyphs(tables, points, family):
    """Check current run text in Unicode format 4 and 12 TrueType maps."""
    from bisect import bisect_left
    from struct import unpack_from
    glyphs = unpack_from(">H", tables[b"maxp"], 4)[0]
    fmt = unpack_from(">h", tables[b"head"], 50)[0]
    if not glyphs or fmt not in (0, 1) or len(tables[b"loca"]) < (glyphs+1)*(4 if fmt else 2):
        raise ValueError("字体字形索引无效")
    offsets = unpack_from(">"+str(glyphs+1)+("I" if fmt else "H"), tables[b"loca"])
    if offsets[-1]*(1 if fmt else 2) > len(tables[b"glyf"]) or any(a>b for a, b in zip(offsets, offsets[1:])):
        raise ValueError("字体轮廓偏移无效")
    cmap = tables[b"cmap"]
    version, count = unpack_from(">HH", cmap)
    if version or not 0 < count <= 256 or 4+count*8 > len(cmap):
        raise ValueError("字体字符映射表无效")
    missing, seen = set(points), set()
    for i in range(count):
        platform, encoding, at = unpack_from(">HHI", cmap, 4+i*8)
        if at+2 > len(cmap):
            raise ValueError("字体字符映射偏移无效")
        if at in seen or not (platform == 0 or platform == 3 and encoding in (1, 10)):
            continue
        kind = unpack_from(">H", cmap, at)[0]
        if kind not in (4, 12):
            continue
        seen.add(at)
        if at+16 > len(cmap):
            raise ValueError("字体字符映射截断")
        length = unpack_from(">I", cmap, at+4)[0] if kind == 12 else unpack_from(">H", cmap, at+2)[0]
        if at+length > len(cmap) or length < 16:
            raise ValueError("字体字符映射长度无效")
        sub = cmap[at:at+length]
        if kind == 4:
            size = unpack_from(">H", sub, 6)[0]
            n = size//2
            if not n or size%2 or 16+n*8 > length:
                raise ValueError("字体分段字符映射无效")
            ends = unpack_from(">"+str(n)+"H", sub, 14)
            starts = unpack_from(">"+str(n)+"H", sub, 16+size)
        else:
            n = unpack_from(">I", sub, 12)[0]
            if not 0 < n <= 0x110000 or 16+n*12 > length:
                raise ValueError("字体扩展字符映射无效")
            starts = [unpack_from(">I", sub, 16+j*12)[0] for j in range(n)]
            ends = [unpack_from(">I", sub, 20+j*12)[0] for j in range(n)]
        if any(starts[j] > ends[j] or j and starts[j] <= ends[j-1] for j in range(n)):
            raise ValueError("字体映射区间重叠")
        for cp in list(missing):
            j = bisect_left(ends, cp)
            if j == n or cp < starts[j]:
                continue
            if kind == 12:
                glyph = unpack_from(">I", sub, 24+j*12)[0] + cp-starts[j]
            else:
                delta = unpack_from(">h", sub, 16+size*2+j*2)[0]
                pos = 16+size*3+j*2
                distance = unpack_from(">H", sub, pos)[0]
                glyph = cp
                if distance:
                    pos += distance+(cp-starts[j])*2
                    if distance%2 or pos < 16+n*8 or pos+2 > length:
                        raise ValueError("字体字形索引越界")
                    glyph = unpack_from(">H", sub, pos)[0]
                    if not glyph:
                        continue
                glyph = (glyph+delta) & 0xffff
            if 0 < glyph < glyphs and offsets[glyph+1] > offsets[glyph]:
                missing.discard(cp)
    if not seen or missing:
        raise ValueError(f"{family} 字形覆盖不足，未通过字符映射核对（{len(missing)} 个字符）")


def verify_fonts(d, doc):
    """Reconcile document settings, relationships, family identity and embedding rights."""
    from hashlib import sha256
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    r = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
    paths = {part for part in doc.namelist() if part.lower().endswith(".odttf")}
    settings = ET.fromstring(doc.read("word/settings.xml"))

    links = _relationships(doc, "document")
    if settings.tag != w+"settings":
        raise ValueError("文档设置无效")
    has_table = "word/fontTable.xml" in doc.namelist()
    for kind in ("settings", "fontTable"):
        matches = [item for item in links if item.get("Type") == r[1:-1]+"/"+kind]
        if kind == "fontTable" and not d.get("embed") and not has_table and not matches:
            continue
        if (len(matches) != 1 or matches[0].get("Target") != kind+".xml" or matches[0].get("TargetMode")
                or "word/"+kind+".xml" not in doc.namelist()):
            raise ValueError("文档未正确引用字体表或设置")

    def flag(value):
        if value not in ("1", "0", "true", "false", "on", "off"):
            raise ValueError("字体嵌入开关无效")
        return value in ("1", "true", "on")

    def enabled(key):
        items = settings.findall(w+key)
        if len(items) > 1:
            raise ValueError("字体嵌入开关重复")
        return bool(items) and flag(items[0].get(w+"val", "1"))

    compact = enabled("saveSubsetFonts")
    if type(d.get("embed")) is not bool or enabled("embedTrueTypeFonts") != d["embed"]:
        raise ValueError("字体嵌入设置与草稿不符")
    if not d["embed"]:
        # An unembedded document can still list its requested families.
        table = ET.fromstring(doc.read("word/fontTable.xml")) if has_table else ()
        if (paths or compact or any(node.tag.startswith(w+"embed") for font in table for node in font)
                or ("word/_rels/fontTable.xml.rels" in doc.namelist() and len(_relationships(doc, "fontTable")))):
            raise ValueError("关闭嵌入后仍包含字体或精简标记")
        return
    optional = {"fzQi": "方正启体简体", "kai": "楷体_GB2312", "zhong": "华文中宋", "nsun": "新宋体"}
    requested = set(d.get("typography", {}).values())
    requested.update(mark[4] for spans in d.get("marks", {}).values() for mark in spans if len(mark) == 5)
    allowed = {"仿宋_GB2312", "Letter Fang", "宋体", "Letter Song"} | {optional[k] for k in requested if k in optional}
    rels = _relationships(doc, "fontTable")
    bindings = {item.get("Id"): "word/" + item.get("Target", "") for item in rels
                if item.get("Id") and item.get("Type") == r[1:-1] + "/font" and not item.get("TargetMode")}
    if len(bindings) != len(rels) or set(bindings.values()) != paths or len(bindings) != len(paths):
        raise ValueError("字体关系缺失或重复")
    fonts = ET.fromstring(doc.read("word/fontTable.xml"))
    if fonts.tag != w+"fonts":
        raise ValueError("字体表无效")
    aliases, entries, used = {}, {}, set()
    for font in fonts:
        name = font.get(w+"name")
        if font.tag != w+"font" or not name or name in aliases:
            raise ValueError("字体名称缺失或重复")
        alternate = font.find(w+"altName")
        aliases[name] = alternate.get(w+"val") if alternate is not None else None
        embedded = [node for node in font if node.tag.startswith(w+"embed")]
        if not embedded:
            continue
        entry = embedded[0]
        if len(embedded) != 1 or entry.tag != w+"embedRegular":
            raise ValueError("嵌入字体形式不符")
        part = bindings.get(entry.get(r+"id"))
        if part not in paths or part in used or not re.fullmatch(r"word/fonts/font\d+\.odttf", part):
            raise ValueError("字体关系或文件不符")
        if name not in allowed:
            raise ValueError("嵌入字体与草稿不符")
        key = bytes.fromhex(entry.get(w+"fontKey", "").strip("{}").replace("-", ""))[::-1]
        if len(key) != 16 or not 32 <= doc.getinfo(part).file_size <= 50000000:
            raise ValueError("内嵌字体数据不完整")
        entries[name] = (part, key, flag(entry.get(w+"subsetted", "0")))
        used.add(part)
    if used != paths or any(len({release, original}.intersection(entries)) != 1
                            for release, original in _FALLBACK.items()):
        raise ValueError("缺少基础字体或包含无引用的字体")
    for release, original in _FALLBACK.items():
        if release in entries and (aliases.get(original) != release or aliases.get(release) != original):
            raise ValueError("备用字体与原字体的替代关系不符")
    subsets = {name for name, (_, _, subset) in entries.items() if subset}
    if bool(subsets) != compact:
        raise ValueError("字体精简标记与文档设置不符")
    files, usage = _font_usage(doc, w) if compact else ([], {})
    actual = {}
    for name, (part, key, subset) in entries.items():
        data = bytearray(doc.read(part))
        for i in range(32):
            data[i] ^= key[i % 16]
        if name in _LICENSED:
            digest = sha256(data).hexdigest()
            if subset:
                actual[name] = digest
            elif digest != _LICENSED[name][1]:
                raise ValueError("备用字库与发行版不符")
        tables = _tables(data, name, subset)
        if subset or name not in _LICENSED:
            original = _FALLBACK.get(name, name)
            assigned = set()
            if subset:
                for label in (name, original, _FAMILY.get(original)):
                    assigned.update(usage.get(label, ()))
            _verify_glyphs(tables, assigned, name)
    if actual:
        document = Path(doc.filename).resolve().parent if doc.filename else Path.cwd().resolve()
        if _rebuild_subsets(files, actual, document) != actual:
            raise ValueError("精简字库与发行字库按实际文稿重建的结果不符")


def _letter_width(d, body, w, require):
    """Use the product's own page profiles, never a path supplied by a draft."""
    sections = list(body.iter(w+"sectPr"))
    require(len(sections) == 1 and len(sections[0].findall(w+"pgSz")) == 1
            and len(sections[0].findall(w+"pgMar")) == 1, "模板分节或纸张")
    size, margins = sections[0].find(w+"pgSz"), sections[0].find(w+"pgMar")
    template = d.get("template", "legacy")
    if template == "legacy":
        # Older drafts do not identify a named template. Do not impose a newer profile.
        width = int(size.get(w+"w", "0")) - int(margins.get(w+"left", "0")) - int(margins.get(w+"right", "0"))
        require(0 < width <= 31680, "旧版正文宽度")
        return width
    script = Path(__file__).resolve()
    cloud = script.parents[1] / "engine"
    base = cloud if cloud.exists() or cloud.is_symlink() else script.parents[3]
    rules_file = base / "src/print-rules.json"
    require(rules_file.resolve() == rules_file and rules_file.is_file(), "排版规则缺失或路径异常")
    rules = json.loads(rules_file.read_text(encoding="utf-8"))["page"]
    require(isinstance(template, str) and template in rules, "模板名称")
    profile = rules[template]
    mode, footer = profile["mode"], profile["footerMode"]
    require(d["mode"] == mode and d.get("footerMode") == footer, "模板收发文或页脚设置")
    width, height = (11906, 16838) if mode == "both" else (11900, 16840)
    expected = dict(top=851, bottom=816 if footer == "classic" else 709, gutter=0, header=profile["header"],
                    left=profile["l"], right=profile["r"], footer={"standard":510,"high":992,"classic":799}[footer])
    require(size.get(w+"w") == str(width) and size.get(w+"h") == str(height)
            and size.get(w+"orient", "portrait") == "portrait"
            and all(margins.get(w+k) == str(v) for k,v in expected.items()), "模板纸张和页边距")
    return width - expected["left"] - expected["right"]


def verify_letter(d, doc, root):
    """Compare the actual Word field positions, including repeated text and drawings."""
    from base64 import b64decode
    from datetime import date
    from hashlib import sha256
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    r = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
    a = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    svg = "{http://schemas.microsoft.com/office/drawing/2016/SVG/main}"
    wp = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}"
    pic = "{http://schemas.openxmlformats.org/drawingml/2006/picture}"
    body = root.find(w+"body")
    parts = iter(body)
    rels = ET.fromstring(doc.read("word/_rels/document.xml.rels"))
    links = {rel.get("Id"): rel for rel in rels}
    used = set()

    def require(ok, name):
        if not ok:
            raise ValueError("工作联系函与草稿不符 · "+name)

    def one(s):
        return re.sub(r"[\t\n]+", " ", clean(s)).strip()

    def clean(s):
        return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", "", s).replace("\r\n", "\n").replace("\r", "\n")

    def lines(s):
        return [line.strip() for line in clean(s).split("\n") if line.strip()]

    def take(tag, name):
        el = next(parts, None)
        require(el is not None and el.tag == w+tag, name)
        return el

    def text(p):
        # Tabs in the tab-stop definition are not characters in the paragraph.
        return "".join((e.text or "") if e.tag == w+"t" else "\n" if e.tag == w+"br" else "\t"
                       for run in p.findall(w+"r") for e in run if e.tag in (w+"t", w+"br", w+"tab"))

    def paragraph(expected, name, wrap=False):
        p = take("p", name)
        actual = text(p)
        require((actual.replace("\n", "") if wrap else actual) == expected, name)
        return p

    def table(expected, name):
        rows = take("tbl", name).findall(w+"tr")
        actual = [[cell.findall(w+"p") for cell in row.findall(w+"tc")] for row in rows]
        require([[[text(p) for p in cell] for cell in row] for row in actual] ==
                [[value.split("\n") if isinstance(value, str) else value for value in row] for row in expected], name)
        return actual

    def target(ref, kind, name):
        rel = links.get(ref)
        require(rel is not None and rel.get("Type") == r[1:-1]+"/"+kind and not rel.get("TargetMode"), name)
        return "word/"+rel.get("Target", "")

    drawing_ids = set()

    def pictures(p, photos, name, point=False):
        drawings = p.findall(w+"r/"+w+"drawing/"+wp+"inline")
        require(len(drawings) == len(photos), name+"数量")
        for drawing, photo in zip(drawings, photos):
            props = drawing.find(wp+"docPr")
            ident = props.get("id") if props is not None else None
            require(ident and ident not in drawing_ids, name+"图片位置编号")
            drawing_ids.add(ident)
            payload = drawing.find(a+"graphic/"+a+"graphicData/"+pic+"pic")
            require(payload is not None, name+"图片位置")
            blip = payload.find(pic+"blipFill/"+a+"blip")
            require(blip is not None and blip.get(r+"link") is None
                    and not any(e.get("hidden") in ("1","true","on") or e.tag == a+"srcRect"
                                or e.tag.startswith(a+"alpha") for e in drawing.iter()), name+"图片可见性")
            x, y = 1027430, 295910
            if photo is not None:
                require(all(type(photo.get(k)) is int and 0 < photo[k] <= 60000 for k in ("w", "h")), name+"草稿图片尺寸")
                pair = len(photos) == 2
                available = (width/20 - (16 if point else 0) - (6 if pair else 0)) / len(photos)
                scale = min(available/photo["w"], (188 if point else 244 if pair else 345)/photo["h"])
                x,y = (int(photo[k]*scale*12700+0.5) for k in ("w","h"))
            for extent in (drawing.find(wp+"extent"), payload.find(pic+"spPr/"+a+"xfrm/"+a+"ext")):
                require(extent is not None and x > 0 and y > 0 and extent.get("cx") == str(x)
                        and extent.get("cy") == str(y), name+"图片尺寸")
            part = target(blip.get(r+"embed"), "image", name)
            require(re.fullmatch(r"word/media/image[0-9]+\.(jpeg|png)", part), name+"引用")
            used.add(part)
            data = doc.read(part)
            if photo is None:
                require(sha256(data).hexdigest() == "f096dc16457033158944c5273b18d36364ec569a3075b1095d595bb82885c8ef", "页首标识")
                vector = list(blip.iter(svg+"svgBlip"))
                require(len(vector) == 1, "矢量标识")
                path = target(vector[0].get(r+"embed"), "image", "矢量标识")
                used.add(path)
                require(sha256(doc.read(path)).hexdigest() == "9b5a4459ebb95c732ac9156462347ecf832ee95117ac2f6c2c98d761382c790a", "矢量标识")
            else:
                prefix, encoded = photo["url"].split(",", 1)
                require(prefix == "data:image/"+part.rsplit(".", 1)[1]+";base64" and
                        not list(blip.iter(svg+"svgBlip")) and data == b64decode(encoded+"="*(-len(encoded)%4), validate=True),
                        name+"原图或顺序")

    require(type(d.get("version")) is int and d["version"] == 1 and
            type(d.get("sync")) is bool and type(d.get("embed")) is bool and
            d.get("mode") in ("both", "one") and d.get("salute") in ("auto", "zhi", "colon") and
            d.get("level") in ("加急", "紧急", "普通"), "草稿版本或函件选项")
    require(len(links) == len(rels), "重复的部件关系")
    width = _letter_width(d, body, w, require)
    require(not any(e.tag in (w+"vanish", w+"webHidden") for e in body.iter()), "隐藏内容")
    require(all(c.tag in (w+"pPr",w+"r") for p in body.iter(w+"p") for c in p), "段落结构")
    issue = date.fromisoformat(d["date"])
    signed = date.fromisoformat(d["signDate"])
    require(not d["sync"] or issue == signed, "落款日期同步")
    # v1.0.x used the issue date for both components, as in validateDraft.
    number = "-".join([one(d["stem"]).rstrip("-"), d.get("numberYear") or d["date"][:4],
                       (d.get("numberMonth") or d["date"][5:7]).zfill(2), d["seq"].zfill(3) if d["seq"] else "___"])
    pictures(paragraph("", "标识位置"), [None], "页首标识")
    paragraph("工作联系函", "标题")
    level = "".join(("☑" if item == d["level"] else "□")+item+" " for item in ("加急","紧急","普通"))
    paragraph(f"文件编号:{number}\t紧急程度：{level}\t发文时间{issue.year}.{issue.month}.{issue.day}",
              "编号、紧急程度或发文时间")
    issuer = [one(d[k]) for k in ("org","branch") if one(d[k])]
    to = re.sub(r"[：:]$", "", re.sub(r"^致\s*[:：]\s*", "", one(d["to"]))).strip()
    both = d["mode"] == "both"
    rows = [["发文部门", issuer, "经办人", one(d["agent"]), "签发", ""]]
    if both:
        rows.append(["收文部门", to, "经办人", one(d["receiver"]), "签收", ""])
    table(rows, "发文、收文部门或经办人")
    subject = re.sub(r"^主题\s*[:：]\s*", "", one(d["subject"]))
    paragraph("主题："+subject, "主题", wrap=True)
    zhi = d["salute"] == "zhi" or (d["salute"] == "auto" and not both)
    paragraph("致："+to if zhi else to+"：", "主送称谓")
    content = lines(d["body"])
    require(bool(content), "缺少正文")
    for i, line in enumerate(content, 1):
        paragraph(line, f"正文第{i}段或段落顺序")

    for idx, block in enumerate(d["blocks"], 1):
        name = f"第{idx}组"
        pics = block["pics"]
        spacer = "  " * max(0,len(pics)-1)
        if block["kind"] == "photo":
            pictures(paragraph(spacer, name+"照片位置"), pics, name)
            if block["caption"]:
                paragraph(clean(block["caption"]), name+"图注")
        else:
            paragraph("", name+"点位表前空段")
            rows = [["专业：", [clean(block["trade"])]],
                    ["图纸名称：", [clean(block["drawing"])], "图纸点位", [clean(block["place"])]]]
            if pics:
                rows.append([spacer])
            rows.extend([[["问题："+clean(block["problem"])]],[["建议："+clean(block["advice"])]]])
            grid = table(rows, name+"点位表")
            if pics:
                pictures(grid[2][0][0], pics, name, point=True)
    require(used == {n for n in doc.namelist() if n.startswith("word/media/")} and
            len(list(body.iter(w+"drawing"))) == len(list(body.iter(a+"blip"))) ==
            1+sum(len(b["pics"]) for b in d["blocks"]), "图片资源或位置")
    closing = one(d["closing"])
    if closing and content[-1] != closing:
        paragraph(closing, "结语")
    attachments = lines(d["attachment"])
    for i, value in enumerate(attachments, 1):
        value = re.sub(r"^附件[：:]\s*", "", value)
        if len(attachments)>1:
            value = str(i)+"、"+re.sub(r"^[0-9]+[、.．]\s*", "", value)
        paragraph(("附件：" if i == 1 else "")+value, f"附件第{i}项")
    sign = paragraph("\n".join(issuer+[f"{signed.year}年{signed.month}月{signed.day}日"]), "落款或签署日期")
    align = sign.find(w+"pPr/"+w+"jc")
    require(align is not None and align.get(w+"val") == "center" and
            sign.find(w+"pPr/"+w+"keepLines") is not None, "落款居中与同页保护")
    section = take("sectPr", "落款后出现多余内容")
    require(next(parts, None) is None, "文末出现多余内容")
    foot = section.find(w+"footerReference")
    require(foot is not None and target(foot.get(r+"id"),"footer","页脚") == "word/footer1.xml", "页脚引用")
    fields = [s.text.strip().split()[0] for s in ET.fromstring(doc.read("word/footer1.xml")).iter(w+"instrText") if s.text and s.text.strip()]
    require(fields in (["PAGE", "NUMPAGES"], ["PAGE","NUMPAGES"]*2), "页码域")
    return number


def verify(folder):
    # Silently selecting the last value would certify an ambiguous draft.
    # Do not put user-supplied field names or values in error messages.
    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError("草稿含重复字段，请重新保存")
        return obj

    def finite(value):
        from math import isfinite
        number = float(value)
        if not isfinite(number):
            raise ValueError("草稿含无效数字，请重新保存")
        return number

    d = json.loads((folder / "draft.json").read_text(encoding="utf-8"),
                   object_pairs_hook=unique, parse_constant=finite, parse_float=finite)
    with ZipFile(folder / "letter.docx") as doc:
        if len(set(doc.namelist())) != len(doc.namelist()) or doc.testzip():
            raise ValueError("DOCX 校验失败")
        root = ET.fromstring(doc.read("word/document.xml"))
        for part in doc.namelist():
            if part != "word/document.xml" and part.endswith((".xml", ".rels")):
                ET.fromstring(doc.read(part))
        # SVG is the second representation of an existing drawing, never an extra photo.
        for part in doc.namelist():
            if part.endswith(".svg"):
                svg = ET.fromstring(doc.read(part))
                if svg.tag != "{http://www.w3.org/2000/svg}svg" or any(el.tag.rsplit("}", 1)[-1] not in ("svg","g","path") for el in svg.iter()):
                    raise ValueError("矢量底图格式异常")
        verify_fonts(d, doc)
        if d.get("format") == "project-document/v1":
            return verify_project(d, doc, root)
        return verify_letter(d, doc, root)


if __name__ == "__main__":
    try:
        print(verify(Path(sys.argv[1])))
    except (ValueError, KeyError, TypeError, IndexError, ET.ParseError, OSError) as e:
        raise SystemExit(f"复核失败：{e}") from None
