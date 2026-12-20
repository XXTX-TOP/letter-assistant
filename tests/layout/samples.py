"""Synthetic work letters from the real exporter. No editor or renderer is started."""

import argparse
import base64
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import zlib


ROOT = Path(__file__).resolve().parents[2]
SCHEMA = "letter-layout-samples/1"
BUDGET = dict(font=5, mixed=10, paragraph=5, wrap=20, page=10, media=5, document=2)
FONTS = ("仿宋_GB2312", "仿宋", "宋体", "黑体", "楷体")
CORPUS = {
    "chinese": ("模拟记录", "请核对本次示例数据"),
    "english": ("Sample", "ReviewThisRecord"),
    "digits": ("012345", "9876543210"),
    "mixed": ("演示A12", "复核ZoneB第03项"),
}
PUNCTUATION = dict(full="，。", half=",.", repeated="……！！")
BASE = dict(font=FONTS[0], sizePt=14, latin="Times New Roman", spacingPt=0, scalePct=100,
            indentChars=2, line={"rule": "exact", "value": 520}, marginMm=25,
            grid=False, widow=True, keepLines=False, kinsoku=True, wordWrap=True,
            autoSpace=False, compress=False, composition="mixed", punctuation="full",
            length=180, paragraphChars=0, media="none", longIssuer=False)
# The order, including the first point form, is stable across prefixes and shards.
SINGLE = [("document", {})]


def vary(category, name, choices):
    SINGLE.extend((category, {name: value}) for value in choices if value != BASE[name])


vary("media", "media", ("point-pair", "photo", "point", "photo-pair"))
vary("font", "font", FONTS)
vary("font", "latin", ("Arial",))
vary("font", "sizePt", (12, 16, 20, 26))
vary("font", "spacingPt", (-2, -1, 1, 2))
vary("font", "scalePct", (80, 90, 110, 120))
vary("mixed", "composition", CORPUS)
vary("mixed", "punctuation", PUNCTUATION)
vary("mixed", "autoSpace", (True,))
vary("mixed", "compress", (True,))
vary("paragraph", "line", (dict(rule=r, value=n) for r, n in
                         [("exact", 400), ("exact", 560), ("exact", 720), ("atLeast", 520), ("auto", 360)]))
vary("paragraph", "indentChars", (0, 1, 3, 4))
vary("paragraph", "grid", (True,))
vary("wrap", "kinsoku", (False,))
vary("wrap", "wordWrap", (False,))
vary("wrap", "length", (1, 27, 28, 29, 55, 56, 57))
vary("page", "length", (499, 500, 501, 1000, 2000, 10000))
vary("page", "marginMm", (15, 20, 30, 40))
vary("page", "widow", (False,))
vary("page", "keepLines", (True,))
vary("page", "paragraphChars", (20, 60))
vary("document", "longIssuer", (True,))


def slots(multiplier, reserved=()):
    """Round-robin within remaining budgets; each 285 indices use five 57-slot quotas."""
    left = Counter({key: multiplier * n for key, n in BUDGET.items()})
    order = [key for key, _ in reserved]
    left.subtract(order)
    if min(left.values()) < 0:
        raise ValueError("单变量配额超限")
    for i in range(max(left.values())):
        order.extend(key for key, n in left.items() if i < n)
    return order


CALIBRATION, HOLDOUT = slots(4, SINGLE), slots(1)


def specification(n):
    holdout = n % 5 == 0
    idx = n // 5 - 1 if holdout else n - 1 - n // 5
    order = HOLDOUT if holdout else CALIBRATION
    group = order[idx % len(order)]
    if not holdout and idx < len(SINGLE):
        return group, "calibration", "single" if idx else "baseline", BASE | SINGLE[idx][1]

    def pick(key, options):
        h = sha256(f"{SCHEMA}/{n}/{key}".encode()).digest()
        return options[int.from_bytes(h[:4], "big") % len(options)]

    values = BASE.copy()
    # A deterministic text marker differentiates combined cases, including the holdout.
    values["marker"] = n
    values["length"] = pick("length", range(36, 421))
    axes = dict(font=FONTS, sizePt=range(12, 27), spacingPt=range(-2, 3),
                scalePct=range(80, 121), composition=list(CORPUS), punctuation=list(PUNCTUATION),
                indentChars=range(5), marginMm=range(15, 41), media=("photo", "photo-pair", "point", "point-pair"))
    for key in ("grid", "widow", "keepLines", "kinsoku", "wordWrap", "autoSpace", "compress", "longIssuer"):
        axes[key] = (False, True)
    targets = {
        "font": "font sizePt spacingPt scalePct", "mixed": "font composition punctuation autoSpace compress",
        "paragraph": "sizePt indentChars grid widow keepLines", "wrap": "composition punctuation kinsoku wordWrap scalePct marginMm",
        "page": "sizePt indentChars marginMm grid widow keepLines", "media": "media font sizePt",
        "document": "font sizePt composition punctuation grid marginMm media longIssuer",
    }
    for key in targets[group].split():
        values[key] = pick(key, axes[key])
    if group in ("page", "document", "paragraph"):
        rule = pick("line", ("exact", "atLeast", "auto"))
        line = pick("multiple", (240, 300, 360, 480)) if rule == "auto" else 20 * pick("pt", range(20, 37))
        values.update(line=dict(rule=rule, value=line), paragraphChars=pick("cut", (40, 80, 120, 200)))
    if group in ("page", "document"):
        values["length"] = pick("long", (420, 499, 500, 501, 900, 1400, 2500, 4800, 10000))
    return group, "holdout" if holdout else "calibration", "combined", values


def paragraphs(v):
    a, b = CORPUS[v["composition"]]
    if "marker" in v:
        digits = f"{v['marker']:05d}"
        alphabet = {"chinese": "〇一二三四五六七八九", "english": "ABCDEFGHIJ"}.get(v["composition"], "0123456789")
        a += "".join(alphabet[int(k)] for k in digits)
    p = PUNCTUATION[v["punctuation"]]
    unit = a + p[:len(p)//2] + b + p[len(p)//2:]
    size = v["length"]
    text = (unit * (size // len(unit) + 1))[:size]
    width = v["paragraphChars"] or size
    return [text[i:i + width] for i in range(0, size, width)]


def image(w, h, color):
    """Construct a marked synthetic RGB test card. No photos or paths are accepted."""
    def chunk(kind, payload):
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))
    rows = b"".join(b"\0" + (color if y % 8 else b"\xff\xff\xff") * w for y in range(h))
    raw = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))
    return dict(w=w, h=h, url="data:image/png;base64," + base64.b64encode(raw).decode())


PICTURES = [image(96, 64, b"\x23\x36\x52"), image(64, 96, b"\x76\x52\x39")]


def letter(v):
    media = v["media"]
    blocks = []
    if media != "none":
        pics = PICTURES if media.endswith("-pair") else PICTURES[:1]
        if media.startswith("point"):
            blocks.append(dict(kind="point", trade="示例专业", drawing="示意图", place="示例点位",
                               problem="模拟图文核对", advice="请核对示例图形", pics=pics))
        else:
            blocks.append(dict(kind="photo", caption="合成图形", pics=pics))
    return dict(template="november", embed=False, subject="关于核对排版样本的函", to="示例接收部门",
                org="合成文书排版实验与质量检查示例中心" if v["longIssuer"] else "示例发文中心",
                branch="演示分部", agent="示例甲", receiver="示例乙", stem="LAB", seq="007",
                date="2026-04-05", signDate="2026-04-06", sync=False, body="\n".join(paragraphs(v)),
                closing="特此函达。", attachment="合成示例清单", blocks=blocks)


NODE = """
const fs = require('node:fs');
const path = require('node:path');
const {render} = require('./src/engine.cjs');
(async () => {
  for (const [id, data] of JSON.parse(fs.readFileSync(0, 'utf8'))) {
    const result = await render(data, path.join(process.argv[1], id), {portable:true});
    if (result.embedded !== false) throw Error('Unexpected font embedding');
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
"""

NS = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "pic": "http://schemas.openxmlformats.org/drawingml/2006/picture",
    "asvg": "http://schemas.microsoft.com/office/drawing/2016/SVG/main",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
}
for prefix, uri in NS.items():
    ET.register_namespace(prefix, uri)
W, R = "{" + NS["w"] + "}", "{" + NS["r"] + "}"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def one(parent, path):
    found = parent.findall(path, NS)
    require(len(found) == 1, f"{path} 应当恰有一项，实际 {len(found)}")
    return found[0]


def text(node):
    return "".join((item.text or "") if item.tag == W+"t" else "\n" if item.tag == W+"br" else "\t"
                   for item in node.iter() if item.tag in (W+"t", W+"br", W+"tab") and W+"val" not in item.attrib)


def enabled(item):
    return item is not None and item.get(W+"val", "1") in ("1", "true", "on")


def attrs(item, **props):
    for key, expected in props.items():
        require(item.get(W+key) == str(expected), f"{item.tag} 属性 {key} 应为 {expected}")


def body_nodes(doc, d):
    body = one(doc, "w:body")
    ps = body.findall("w:p", NS)
    lines = d["body"].splitlines()
    selected = ps[5:5+len(lines)]
    require([text(p) for p in selected] == lines, "正文顺序或分段变化")
    return selected


def check_original_flow(doc, d):
    """Independently check the real November original before any lab overrides."""
    nodes = body_nodes(doc, d)
    # 14 pt, 2 em initial indent, 5 lines in a 8958 twip body. Latin is half width.
    for i, p in enumerate(nodes):
        width = 560 + sum(140 if ord(c) < 128 else 280 for c in text(p))
        follow = i == len(nodes)-1 and not d["blocks"] and width <= 5*8958
        require(enabled(p.find("w:pPr/w:keepNext", NS)) == follow, "原稿正文跟随异常")
        require(enabled(one(p, "w:pPr/w:widowControl")), "原稿孤行控制丢失")
    return nodes


def flags(v):
    return dict(widowControl=v["widow"], kinsoku=v["kinsoku"], wordWrap=v["wordWrap"],
                autoSpaceDE=v["autoSpace"], autoSpaceDN=v["autoSpace"], snapToGrid=v["grid"],
                overflowPunct=False, topLinePunct=False)


def margin(v):
    return round(v["marginMm"] * 1440 / 25.4)


def derive(source, dest, d, v):
    with ZipFile(source) as package:
        parts = {name: package.read(name) for name in package.namelist()}
    doc = ET.fromstring(parts["word/document.xml"])
    settings = ET.fromstring(parts["word/settings.xml"])
    section = one(doc, "w:body/w:sectPr")
    grid = one(section, "w:docGrid")
    attrs(grid, type="default")
    if v["grid"]:
        grid.set(W+"type", "lines")
        grid.set(W+"linePitch", "520")
    margins = one(section, "w:pgMar")
    for direction in ("top", "bottom", "left", "right"):
        margins.set(W+direction, str(margin(v)))
    compress = one(settings, "w:characterSpacingControl")
    attrs(compress, val="doNotCompress")
    if v["compress"]:
        compress.set(W+"val", "compressPunctuation")
    nodes = check_original_flow(doc, d)
    for p in nodes:
        props = one(p, "w:pPr")
        # Preserve the historical laboratory control. Variant comparisons must
        # vary only their declared axes, even when the product's flow changes.
        if p is nodes[-1] and not d["blocks"] and props.find(W+"keepNext") is None:
            props.insert(0, ET.Element(W+"keepNext"))
        attrs(one(props, "w:spacing"), line=520, lineRule="exact")
        attrs(one(props, "w:ind"), firstLine=560)
        for key, value in flags(v).items():
            toggle = one(props, "w:"+key)
            require(enabled(toggle) == flags(BASE)[key], "导出引擎缺少预期的原始段落设置 "+key)
            toggle.set(W+"val", str(int(value)))
        if v["keepLines"]:
            props.insert(1 if props.find(W+"keepNext") is not None else 0, ET.Element(W+"keepLines"))
        line = one(props, "w:spacing")
        line.set(W+"lineRule", v["line"]["rule"])
        line.set(W+"line", str(v["line"]["value"]))
        indent = one(props, "w:ind")
        indent.attrib.pop(W+"firstLine", None)
        indent.set(W+"firstLineChars", str(100*v["indentChars"]))
        for rp in p.findall(".//w:rPr", NS):
            attrs(one(rp, "w:sz"), val=28)
            fonts = one(rp, "w:rFonts")
            for key in ("ascii", "hAnsi", "cs", "eastAsia"):
                fonts.set(W+key, v["font"] if key == "eastAsia" else v["latin"])
            size = one(rp, "w:sz")
            pos = list(rp).index(size)
            rp.insert(pos, ET.Element(W+"spacing", {W+"val": str(20*v["spacingPt"])}))
            rp.insert(pos+1, ET.Element(W+"w", {W+"val": str(v["scalePct"])}))
            size.set(W+"val", str(v["sizePt"]*2))
            one(rp, "w:szCs").set(W+"val", str(v["sizePt"]*2))
    parts["word/document.xml"] = ET.tostring(doc, encoding="utf-8", xml_declaration=True)
    parts["word/settings.xml"] = ET.tostring(settings, encoding="utf-8", xml_declaration=True)
    with ZipFile(dest, "x") as result:
        for name, payload in sorted(parts.items()):
            info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            result.writestr(info, payload, compress_type=ZIP_DEFLATED)


def check_typography(doc, settings, d, v):
    section = one(doc, "w:body/w:sectPr")
    attrs(one(section, "w:pgSz"), w=11906, h=16838)
    attrs(one(section, "w:pgMar"), **dict.fromkeys(("top", "bottom", "left", "right"), margin(v)))
    grid = one(section, "w:docGrid")
    attrs(grid, type="lines" if v["grid"] else "default")
    require(grid.get(W+"linePitch") == ("520" if v["grid"] else None), "网格行距异常")
    attrs(one(settings, "w:characterSpacingControl"), val="compressPunctuation" if v["compress"] else "doNotCompress")
    attrs(one(settings, "w:compat/w:compatSetting"), name="compatibilityMode", val="15")
    require(settings.find(W+"embedTrueTypeFonts") is None, "不应嵌入字体")
    selected = body_nodes(doc, d)
    for i, p in enumerate(selected):
        pp = one(p, "w:pPr")
        for key, value in flags(v).items():
            require(enabled(one(pp, "w:"+key)) == value, "分页或中文排版控制不符 "+key)
        require(enabled(pp.find(W+"keepLines")) == v["keepLines"], "段中不分页异常")
        require(enabled(pp.find(W+"keepNext")) == (i == len(selected)-1 and not d["blocks"]), "正文跟随异常")
        attrs(one(pp, "w:spacing"), lineRule=v["line"]["rule"], line=v["line"]["value"])
        attrs(one(pp, "w:ind"), firstLineChars=100*v["indentChars"])
        runs = p.findall("w:r", NS)
        require(runs, "正文缺少文字")
        for parent in [pp] + runs:
            rp = one(parent, "w:rPr")
            attrs(one(rp, "w:rFonts"), eastAsia=v["font"], ascii=v["latin"], hAnsi=v["latin"], cs=v["latin"])
            attrs(one(rp, "w:spacing"), val=v["spacingPt"]*20)
            attrs(one(rp, "w:w"), val=v["scalePct"])
            for element in ("w:sz", "w:szCs"):
                attrs(one(rp, element), val=v["sizePt"]*2)
    return len(selected)


def check_tables(doc, d):
    expected = [
        [["发文部门", d["org"]+d["branch"], "经办人", d["agent"], "签发", ""],
         ["收文部门", d["to"], "经办人", d["receiver"], "签收", ""]]
    ]
    for b in d["blocks"]:
        if b["kind"] == "point":
            expected.append([["专业：", b["trade"]], ["图纸名称：", b["drawing"], "图纸点位", b["place"]],
                             ["  " if len(b["pics"]) == 2 else ""], ["问题："+b["problem"]], ["建议："+b["advice"]]])
    tables = doc.findall(".//w:tbl", NS)
    require(len(tables) == len(expected), "表格数量异常")
    widths = []
    for table, cells in zip(tables, expected):
        rows = table.findall("w:tr", NS)
        require([[text(c) for c in row.findall("w:tc", NS)] for row in rows] == cells, "表格字段或签字留空不符")
        grid = [int(col.get(W+"w")) for col in table.findall("w:tblGrid/w:gridCol", NS)]
        require(len(grid) == (6 if len(rows) == 2 else 4), "表格列数不符")
        attrs(one(table, "w:tblPr/w:tblW"), w=sum(grid), type="dxa")
        for i, row in enumerate(rows):
            require(enabled(row.find("w:trPr/w:cantSplit", NS)) == (i < 3), "表格跨页控制异常")
            col = 0
            for cell in row.findall("w:tc", NS):
                span = cell.find("w:tcPr/w:gridSpan", NS)
                delta = int(span.get(W+"val")) if span is not None else 1
                attrs(one(cell, "w:tcPr/w:tcW"), w=sum(grid[col:col+delta]))
                col += delta
            require(col == len(grid), "表格合并列异常")
        widths.append(sum(grid))
    return widths

def check_parts(package, doc, d):
    names = set(package.namelist())
    require(len(names) == len(package.namelist()), "重复的 ZIP 部件")
    links = {}
    for rel in ET.fromstring(package.read("word/_rels/document.xml.rels")):
        rid = rel.get("Id")
        require(rid not in links and rel.get("TargetMode", "Internal") == "Internal", "重复或外部关系")
        links[rid] = (rel.get("Type"), "word/"+rel.get("Target"))

    def target(rid, kind):
        rel, path = links[rid]
        require(rel == NS["r"]+"/"+kind and path in names, "部件关系异常 "+kind)
        return path

    root = ET.fromstring(package.read("_rels/.rels"))
    require(len(root) == 1 and root[0].get("Target") == "word/document.xml"
            and root[0].get("Type") == NS["r"]+"/officeDocument" and root[0].get("TargetMode") is None,
            "缺少内部正文关系")
    footer_id = one(doc, "w:body/w:sectPr/w:footerReference").get(R+"id")
    require(target(footer_id, "footer") == "word/footer1.xml", "页脚路径异常")
    for kind in ("styles", "settings"):
        require(list(links.values()).count((NS["r"]+"/"+kind, "word/"+kind+".xml")) == 1, "缺少部件关系 "+kind)
    footer = ET.fromstring(package.read("word/footer1.xml"))
    for part in ("mc:Choice", "mc:Fallback"):
        branch = one(footer, ".//"+part)
        fields = [r.text.strip().split()[0] for r in branch.findall(".//w:instrText", NS)]
        tokens = [r.get(W+"fldCharType") for r in branch.findall(".//w:fldChar", NS)]
        require(fields == ["PAGE", "NUMPAGES"] and tokens == ["begin", "separate", "end"]*2, "页码或总页数字段异常")
    types = ET.fromstring(package.read("[Content_Types].xml"))
    content = {item.get("PartName"): item.get("ContentType") for item in types if item.get("PartName")}
    for name, kind in (("document", "document.main"), ("styles", "styles"), ("footer1", "footer"), ("settings", "settings")):
        want = "application/vnd.openxmlformats-officedocument.wordprocessingml."+kind+"+xml"
        require(content.get("/word/"+name+".xml") == want, "部件类型不符 "+name)
    images = [(ROOT/"src/logo.jpg").read_bytes()]
    images.extend(base64.b64decode(pic["url"].split(",")[1]) for b in d["blocks"] for pic in b["pics"])
    placements = doc.findall(".//wp:inline", NS)
    require(len(doc.findall(".//w:tbl//wp:inline", NS)) == (len(images)-1 if d["blocks"] and d["blocks"][0]["kind"] == "point" else 0),
            "表内图片位置异常")
    require(len(placements) == len(images), "正文图片数不符")
    allowed = {"[Content_Types].xml", "_rels/.rels", "word/_rels/document.xml.rels", "word/document.xml",
               "word/footer1.xml", "word/settings.xml", "word/styles.xml"}
    for shape, original in zip(placements, images):
        path = target(one(shape, ".//a:blip").get(R+"embed"), "image")
        require(package.read(path) == original, "图片内容或顺序异常")
        allowed.add(path)
        ext = one(shape, "wp:extent")
        scaled = one(shape, ".//a:xfrm/a:ext")
        require(ext.attrib == scaled.attrib and all(int(ext.get(k)) > 0 for k in ("cx", "cy")), "图片尺寸异常")
    vector = target(one(placements[0], ".//asvg:svgBlip").get(R+"embed"), "image")
    expected_svg = json.loads((ROOT/"src/assets/brand-vectors.json").read_text(encoding="utf-8"))["color"]
    require(package.read(vector) == expected_svg.encode(), "公开矢量标识不符")
    allowed.add(vector)
    require(names == allowed, "存在额外部件、字体或缺少部件")
    require(len(links) == len(images)+4 and all(path in names for _, path in links.values()), "多余或失效的关系")
    return len(images), fields


def check_docx(path, d, v):
    with ZipFile(path) as z:
        doc = ET.fromstring(z.read("word/document.xml"))
        settings = ET.fromstring(z.read("word/settings.xml"))
        checked = check_typography(doc, settings, d, v)
        widths = check_tables(doc, d)
        images, fields = check_parts(z, doc, d)
        ps = one(doc, "w:body").findall("w:p", NS)
        meta = "文件编号:LAB-2026-04-007\t紧急程度：□加急 □紧急 ☑普通 \t发文时间2026.4.5"
        title = ["", "工作联系函", meta, "主题："+d["subject"], d["to"]+"："]
        extra = []
        for b in d["blocks"]:
            extra.extend(["  " if len(b["pics"]) == 2 else "", b["caption"]] if b["kind"] == "photo" else [""])
        tail = [d["closing"], "附件："+d["attachment"], d["org"]+"\n"+d["branch"]+"\n2026年4月6日"]
        require([text(p) for p in ps] == title + d["body"].splitlines() + extra + tail, "正文、编号、结语或落款不符")
        for p in ps[-3:-1]:
            require(enabled(one(p, "w:pPr/w:keepNext")), "结语或附件缺少与下段同页设置")
        require(enabled(one(ps[-1], "w:pPr/w:keepLines")), "落款缺少段中不分页")
        attrs(one(ps[-1], "w:pPr/w:jc"), val="center")
        attrs(one(ps[-1], "w:pPr/w:spacing"), before=520, line=480, lineRule="exact")
        return dict(status="passed", bodyParagraphs=checked, tables=len(widths), tableWidthsTwips=widths,
                    tableWiderThanTextArea=any(w > 11906-2*margin(v) for w in widths),
                    images=images, footerFields=fields, signingLines=3, embeddedFonts=0,
                    grid=one(doc, "w:body/w:sectPr/w:docGrid").get(W+"type"))


def record(n, folder, staged):
    group, dataset, kind, variables = specification(n)
    d = letter(variables)
    sid = f"layout-{n:05d}"
    path = folder/(sid+".docx")
    if staged is not None:
        derive(staged/sid/"letter.docx", path, d, variables)
    require(path.is_file() and not path.is_symlink(), f"缺少普通样本文件 {sid}")
    actual = check_docx(path, d, variables)
    expected = dict(bodyCharacters=variables["length"], bodyParagraphs=len(d["body"].splitlines()),
                    bodySha256=sha256(d["body"].encode()).hexdigest(),
                    images=1+sum(len(b["pics"]) for b in d["blocks"]), tables=1+int(variables["media"].startswith("point")),
                    footerFields=["PAGE", "NUMPAGES"], signingLines=3, grid="lines" if variables["grid"] else "default",
                    embeddedFonts=0)
    for key in ("bodyParagraphs", "images", "tables", "footerFields", "signingLines", "grid", "embeddedFonts"):
        require(expected[key] == actual[key], f"{sid} 预期不符 {key}")
    require(sum(map(len, d["body"].splitlines())) == expected["bodyCharacters"], "正文长度不符")
    input_sha = sha256(json.dumps(d, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
    return dict(id=sid, file=path.name, dataset=dataset, category=group, design=kind, variables=variables,
                inputSha256=input_sha,
                expected=expected, sha256=sha256(path.read_bytes()).hexdigest(), ooxml=actual, rendering=None)


def review(folder, staged, start, count):
    samples = []
    for n in range(start, start+count):
        try:
            samples.append(record(n, folder, staged))
        except Exception as exc:
            raise ValueError(f"layout-{n:05d} 复核异常，{exc}") from exc
    require(len({item["sha256"] for item in samples}) == count, "批内样本文件重复")
    require({file.name for file in folder.glob("*.docx")} == {row["file"] for row in samples}, "发现清单外的 DOCX")
    sources = ["tests/layout/samples.py", "src/engine.cjs", "src/layout.js", "src/docx.js",
               "src/letter.js", "src/print-rules.json", "src/paired-output.cjs", "src/footer.xml"]
    return dict(schema=SCHEMA, start=start, count=count, synthetic=True, exporter="src/engine.cjs",
                sourceSha256={name: sha256((ROOT/name).read_bytes()).hexdigest() for name in sources},
                datasets=dict(Counter(row["dataset"] for row in samples)),
                categories=dict(Counter(row["category"] for row in samples)), samples=samples)


def original_index(folder, records, offset, staged=None):
    """Keep one untouched exporter output per input. ZIP timestamps vary between calls."""
    require(type(offset) is int and offset >= 0 and offset % 100 == 0
            and len(records) in (1, 100, 1000) and offset+min(len(records), 100) <= len(records),
            "原件范围须为一份单件或批内完整的 100 份窗口")
    target = folder/"originals"
    if staged is not None:
        target.mkdir()
    groups = {}
    for row in records[offset:offset+100]:
        key, sid = row["inputSha256"], row["id"]
        require(key not in groups or groups[key]["dataset"] == row["dataset"], "同一草稿跨数据集")
        if key not in groups:
            groups[key] = dict(id=sid, file=sid+".docx", dataset=row["dataset"], inputSha256=key, variants=[])
        group = groups[key]
        group["variants"].append(sid)
        path = target/group["file"]
        if staged is not None and group["id"] == sid:
            with path.open("xb") as dest:
                dest.write((staged/sid/"letter.docx").read_bytes())
        require(path.is_file() and not path.is_symlink(), "缺少普通原始 DOCX")
        if staged is None and group["id"] != sid:
            continue
        source = staged/sid/"letter.docx" if staged is not None else path
        digest = sha256()
        with ZipFile(source) as z:
            require(len(set(z.namelist())) == len(z.namelist()), "原件含重复部件")
            for name in sorted(z.namelist()):
                digest.update(name.encode()+b"\0"+sha256(z.read(name)).digest())
            if group["id"] == sid:
                doc = ET.fromstring(z.read("word/document.xml"))
                draft = letter(row["variables"])
                check_parts(z, doc, draft)
                first = check_original_flow(doc, draft)[0]
                font = one(first, "w:pPr/w:rPr/w:rFonts")
                group.update(sha256=sha256(path.read_bytes()).hexdigest(), partsSha256=digest.hexdigest(),
                             requested=dict(font=font.attrib[W+"eastAsia"], latin=font.attrib[W+"ascii"]))
        require(group["partsSha256"] == digest.hexdigest(), "同一草稿的导出内容不一致")
    unique = list(groups.values())
    require(len({item["partsSha256"] for item in unique}) == len(unique), "不同输入产生了重复原件")
    require({p.name for p in target.glob("*.docx")} == {g["file"] for g in unique}, "原件目录与样本不符")
    return dict(schema="letter-layout-originals/1", offset=offset, count=len(unique), originals=unique)


def verify_originals(folder, records, offset):
    index = original_index(folder, records, offset)
    stored = json.loads((folder/"originals/index.json").read_text(encoding="utf-8"))
    require(stored == index, "原件摘要或来源索引不一致")
    return index["originals"]


def main():
    parser = argparse.ArgumentParser(description="生成合成工作联系函并复核 OOXML")
    parser.add_argument("--out", type=Path, required=True, help="新的或空的输出目录，复核时指向原目录")
    parser.add_argument("--start", type=int, help="起始序号，从 1 开始")
    parser.add_argument("--count", type=int, help="本批数量，默认 100，本地仅 1")
    parser.add_argument("--verify", action="store_true", help="只复核清单及现有 DOCX")
    parser.add_argument("--original-offset", type=int, help="额外保留该偏移开始的原始 DOCX，批内限 100 份")
    args = parser.parse_args()
    folder = args.out
    manifest = folder/"manifest.json"
    previous = json.loads(manifest.read_text(encoding="utf-8")) if args.verify else {}
    start = args.start if args.start is not None else previous.get("start", 1)
    count = args.count if args.count is not None else previous.get("count", 100)
    if type(count) is not int or type(start) is not int or not (1 <= count <= 1000 and 1 <= start <= 57001-count):
        parser.error("每批 1 至 1000 份，序号 1 至 57000")
    if count != 1 and (os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted"):
        parser.error("批量生成与复核仅在 GitHub 托管运行器上执行。本机请指定 --count 1")
    offset = args.original_offset
    if offset is not None and (count not in (1, 100, 1000) or offset < 0 or offset % 100 or offset >= count):
        parser.error("原件偏移应在指定范围内，按 100 递增")
    if args.verify:
        require(previous.get("count") == count and previous.get("start") == start, "复核范围与清单不一致")
        require(previous == review(folder, None, start, count), "文件 SHA、变量、结构或清单发生变化")
        if offset is not None or (folder/"originals").exists():
            if offset is None:
                offset = json.loads((folder/"originals/index.json").read_text(encoding="utf-8"))["offset"]
            verify_originals(folder, previous["samples"], offset)
    else:
        folder.mkdir(parents=True, exist_ok=True)
        require(not any(folder.iterdir()), "请使用空目录以免覆盖旧样本")
        with TemporaryDirectory(prefix="letter-layout-") as tmp:
            requests = [(f"layout-{n:05d}", letter(specification(n)[3])) for n in range(start, start+count)]
            subprocess.run(["node", "-e", NODE, tmp], cwd=ROOT, input=json.dumps(requests, ensure_ascii=False),
                           text=True, encoding="utf-8", check=True)
            result = review(folder, Path(tmp), start, count)
            if offset is not None:
                index = original_index(folder, result["samples"], offset, Path(tmp))
                with (folder/"originals/index.json").open("x", encoding="utf-8") as stream:
                    json.dump(index, stream, ensure_ascii=False, indent=2, sort_keys=True)
                    stream.write("\n")
            with manifest.open("x", encoding="utf-8") as stream:
                json.dump(result, stream, ensure_ascii=False, indent=2, sort_keys=True)
                stream.write("\n")
    print(f"已核对 {count} 份合成 DOCX 的 OOXML 和文件摘要，未渲染。")


if __name__ == "__main__":
    main()
