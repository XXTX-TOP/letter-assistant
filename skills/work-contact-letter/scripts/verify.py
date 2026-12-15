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


def verify_project(d, doc, text):
    def require(condition, reason):
        if not condition:
            raise ValueError(reason)

    def compact(s):
        return re.sub(r"\s+", "", s)

    contents = compact(text)
    job = d.get("job")
    fields = [("" if d.get("sheet") else d["title"]), d["body"], d["afterTable"], d["confirmation"]]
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
        root = ET.fromstring(doc.read("word/document.xml"))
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


def verify_fonts(d, doc):
    """Verify the font bindings and editable embedding bits in the saved copy."""
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    r = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
    paths = {part for part in doc.namelist() if part.endswith(".odttf")}
    if not d["embed"]:
        if paths:
            raise ValueError("关闭嵌入后仍包含字体")
        return
    optional = {"fzQi": "方正启体简体", "kai": "楷体_GB2312", "zhong": "华文中宋", "nsun": "新宋体"}
    requested = set(d.get("typography", {}).values())
    requested.update(mark[4] for spans in d.get("marks", {}).values() for mark in spans if len(mark) == 5)
    allowed = {"仿宋_GB2312", "Letter Fang", "宋体", "Letter Song"} | {optional[k] for k in requested if k in optional}
    rels = ET.fromstring(doc.read("word/_rels/fontTable.xml.rels"))
    bindings = {item.get("Id"): "word/" + item.get("Target", "") for item in rels
                if item.get("Type") == r[1:-1] + "/font" and not item.get("TargetMode")}
    used, names = set(), set()
    for font in ET.fromstring(doc.read("word/fontTable.xml")):
        entry = font.find(w+"embedRegular")
        if entry is None:
            continue
        name = font.get(w+"name")
        part = bindings.get(entry.get(r+"id"))
        if part not in paths or part in used or not re.fullmatch(r"word/fonts/font\d+\.odttf", part):
            raise ValueError("字体关系或文件不符")
        if name not in allowed or name in names:
            raise ValueError("嵌入字体与草稿不符")
        names.add(name)
        used.add(part)
        key = bytes.fromhex(entry.get(w+"fontKey", "").strip("{}").replace("-", ""))[::-1]
        data = bytearray(doc.read(part))
        if len(key) != 16 or len(data) < 32:
            raise ValueError("内嵌字体数据不完整")
        for i in range(32):
            data[i] ^= key[i % 16]
        if name in {"Letter Fang", "Letter Song"}:
            from hashlib import sha256
            licensed = {"Letter Fang": "f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e",
                        "Letter Song": "bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef"}
            if sha256(data).hexdigest() != licensed[name]:
                raise ValueError("备用字库与发行版不符")
        count = int.from_bytes(data[4:6], "big")
        if data[:4] != b"\x00\x01\x00\x00" or not 0 < count <= 1024 or 12+16*count > len(data):
            raise ValueError("无效的 TrueType 字体")
        tables = [i for i in range(12, 12+16*count, 16) if data[i:i+4] == b"OS/2"]
        if len(tables) != 1:
            raise ValueError("缺少字体嵌入属性")
        start = int.from_bytes(data[tables[0]+8:tables[0]+12], "big")
        size = int.from_bytes(data[tables[0]+12:tables[0]+16], "big")
        if size < 10 or start+size > len(data) or int.from_bytes(data[start+8:start+10], "big") & 0x206:
            raise ValueError("所选字体不支持可编辑嵌入")
    if used != paths or len(names.intersection({"仿宋_GB2312", "Letter Fang"})) != 1 or not names.intersection({"宋体", "Letter Song"}):
        raise ValueError("缺少基础字体或包含无引用的字体")


def verify_letter(d, doc, root):
    """Compare the actual Word field positions, including repeated text and drawings."""
    from base64 import b64decode
    from datetime import date
    from hashlib import sha256
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    r = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
    a = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    svg = "{http://schemas.microsoft.com/office/drawing/2016/SVG/main}"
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

    def pictures(p, photos, name):
        drawings = list(p.iter(a+"blip"))
        require(len(drawings) == len(photos), name+"数量")
        for blip, photo in zip(drawings, photos):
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
                require(all(type(photo.get(k)) is int and 0 < photo[k] <= 60000 for k in ("w", "h")), name+"草稿图片尺寸")
                prefix, encoded = photo["url"].split(",", 1)
                require(prefix == "data:image/"+part.rsplit(".", 1)[1]+";base64" and
                        not list(blip.iter(svg+"svgBlip")) and data == b64decode(encoded+"="*(-len(encoded)%4), validate=True),
                        name+"原图或顺序")

    require(type(d.get("version")) is int and d["version"] == 1 and
            type(d.get("sync")) is bool and type(d.get("embed")) is bool and
            d.get("mode") in ("both", "one") and d.get("salute") in ("auto", "zhi", "colon") and
            d.get("level") in ("加急", "紧急", "普通"), "草稿版本或函件选项")
    require(len(links) == len(rels), "重复的部件关系")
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
                pictures(grid[2][0][0], pics, name)
    require(used == {n for n in doc.namelist() if n.startswith("word/media/")} and
            len(list(body.iter(a+"blip"))) == 1+sum(len(b["pics"]) for b in d["blocks"]), "图片资源或位置")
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
    d = json.loads((folder / "draft.json").read_text(encoding="utf-8"))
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
            return verify_project(d, doc, "".join(root.itertext()))
        return verify_letter(d, doc, root)


if __name__ == "__main__":
    try:
        print(verify(Path(sys.argv[1])))
    except (ValueError, KeyError, TypeError, IndexError, ET.ParseError, OSError) as e:
        raise SystemExit(f"复核失败：{e}") from None
