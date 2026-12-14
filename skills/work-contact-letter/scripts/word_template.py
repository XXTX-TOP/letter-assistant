"""Offline named Word fields. Data only, no macro or template expressions."""
import argparse
from collections import Counter
from io import BytesIO
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from xml.dom import minidom
from xml.parsers.expat import ExpatError
from zipfile import BadZipFile, ZipFile

MB = 1024 ** 2
BODY = "word/document.xml"
TYPES = "[Content_Types].xml"
DOC = "application/vnd.openxmlformats-officedocument.wordprocessingml.{}.main+xml"
NS = {"http://schemas.openxmlformats.org/wordprocessingml/2006/main",
      "http://purl.oclc.org/ooxml/wordprocessingml/main"}
NAME = re.compile(r"[a-zA-Z0-9\u3400-\u9fff][a-zA-Z0-9\u3400-\u9fff _（）()·.-]{0,39}")
SLOT = re.compile(r"\{\{([^{}\n\t]{1,40})\}\}")
READONLY = set("fldChar instrText fldSimple ins del moveFrom moveTo hyperlink sdt object "
               "contentPart commentRangeStart footnoteReference endnoteReference ruby oMath "
               "AlternateContent pPrChange rPrChange txbxContent".split())
BREAKS = set("br cr tab drawing pict sym noBreakHyphen softHyphen".split())


def check(ok, message="文档格式不符，请使用普通 DOCX 或 DOTX 副本。"):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    check(len(set(k for k, _ in pairs)) == len(pairs), "JSON 包含重复字段。")
    return dict(pairs)


def data_file(path):
    check(path.is_file() and path.stat().st_size <= 2 * MB, "请提供 2 MB 以内的 UTF-8 JSON 文件。")
    return json.loads(path.read_text("utf-8-sig"), object_pairs_hook=unique)


def xml(data):
    check(len(data) <= 12 * MB)
    source = data.decode("utf-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig")
    check(not re.search(r"<!\s*(?:DOCTYPE|ENTITY)\b", source, re.I) and "\0" not in source)
    return minidom.parseString(source)


def content(node):
    return "".join(n.data for n in node.childNodes if n.nodeType in (n.TEXT_NODE, n.CDATA_SECTION_NODE))


def joined(p):
    return "".join(content(n) for n in p.getElementsByTagName("*") if n.localName in ("t", "delText", "instrText"))


def marker(s):
    return "{{" in s or "}}" in s


def token(key):
    check(isinstance(key, str) and key == key.strip() and NAME.fullmatch(key),
          "填写项名称须为 1 到 40 个字，以汉字、字母或数字开头。")
    return "{{" + key + "}}"


def read_doc(package, suffix):
    check(suffix in (".docx", ".dotx"), "请先把旧版 DOC 用 Word、WPS 或 LibreOffice 另存为 DOCX 副本。")
    files = package.infolist()
    check(len(files) <= 3000 and sum(x.file_size for x in files) <= 200 * MB)
    check(len({x.filename.lower() for x in files}) == len(files))
    check({BODY, TYPES, "_rels/.rels"} <= set(package.namelist()))
    for item in files:
        path = item.filename
        check(item.file_size <= 120 * MB and item.compress_type in (0, 8) and not item.flag_bits & 1)
        check(not re.search(r"(^/|[\\:\0]|(?:^|/)\.\.?(?:/|$))", path))
        check(not re.search(r"(^|/)(vbaproject(?:signature)?\.bin|activex/|embeddings/|_xmlsignatures/)", path, re.I),
              "该原件含签名、宏或嵌入对象。请另备可复用的空白底稿。")
        if path.endswith(".rels"):
            for rel in xml(package.read(path)).getElementsByTagNameNS("*", "Relationship"):
                dest = rel.getAttribute("Target")
                if rel.getAttribute("TargetMode").lower() == "external" or re.match(r"^(?:[a-zA-Z]+:|[\\/]{2})", dest):
                    check(rel.getAttribute("Type").endswith("/hyperlink"), "请先移除外链图片或外部模板。")
        if re.fullmatch(r"word/(header|footer|comments|footnotes|endnotes)[^/]*\.xml", path, re.I):
            check(not any(marker(joined(p)) for p in xml(package.read(path)).getElementsByTagNameNS("*", "p")),
                  "页眉、页脚或批注中的标记不支持自动填入。")
        if path == "word/settings.xml":
            for n in xml(package.read(path)).getElementsByTagNameNS("*", "documentProtection"):
                check(n.getAttributeNS(n.namespaceURI, "enforcement").lower() in ("", "0", "false", "off"),
                      "原件已限制编辑。")
    types = xml(package.read(TYPES))
    check(not re.search("macroenabled|vbaproject|oleobject|activex|digital-signature", types.toxml(), re.I))
    main = [e for e in types.getElementsByTagNameNS("*", "Override") if e.getAttribute("PartName") == "/" + BODY]
    check(len(main) == 1 and main[0].getAttribute("ContentType") == DOC.format("template" if suffix == ".dotx" else "document"),
          "文件扩展名与 Word 内部类型不符，不能只改后缀。")
    doc = xml(package.read(BODY))
    ns = doc.documentElement.namespaceURI
    check(ns in NS and doc.documentElement.localName == "document")
    check(len(doc.getElementsByTagNameNS(ns, "body")) == 1 and len(doc.getElementsByTagNameNS(ns, "p")) <= 6000)
    return doc, types, main[0]


def direct(node, tag):
    return [n for n in node.childNodes if n.nodeType == n.ELEMENT_NODE
            and n.namespaceURI == node.namespaceURI and n.localName == tag]


def continuation(cell):
    props = direct(cell, "tcPr")
    merge = direct(props[0], "vMerge") if props else []
    return bool(merge) and merge[0].getAttributeNS(cell.namespaceURI, "val") != "restart"


def blocks(doc):
    """Use paragraphs in the body and in non-nested table cells only."""
    ns = doc.documentElement.namespaceURI
    result = []
    for index, p in enumerate(doc.getElementsByTagNameNS(ns, "p"), 1):
        parent = p.parentNode
        ancestry = []
        while parent and parent != doc.documentElement:
            ancestry.append(parent.localName)
            parent = parent.parentNode
        children = p.getElementsByTagName("*")
        editable = ancestry in (["body"], ["tc", "tr", "tbl", "body"]) and not any(n.localName in READONLY for n in children)
        if ancestry and ancestry[0] == "tc" and continuation(p.parentNode):
            check(not marker(joined(p)), "纵向合并单元格的续行有填写标记，请先在 Word 中把标记移到合并首格。")
            continue
        if not editable:
            check(not marker(joined(p)), "只读位置有标记，请将它放入普通段落或表格。")
            continue
        groups, group, tabbed = [], [], False
        for n in children:
            if n.namespaceURI != ns or n.parentNode.localName != "r" or n.parentNode.parentNode != p:
                continue
            if n.localName == "t":
                group.append(n)
            elif n.localName in BREAKS:
                if group:
                    groups.append((group, tabbed))
                tabbed = n.localName == "tab" and bool(group or tabbed)
                group = []
        if group:
            groups.append((group, tabbed))
        if not groups and ancestry[0] == "tc" and not any(n.localName in BREAKS for n in children):
            groups.append(([], False))
        for k, (nodes, tabbed) in enumerate(groups, 1):
            result.append({"id": str(index)+"."+str(k), "text": "".join(map(content, nodes)),
                           "nodes": nodes, "p": p, "cell": ancestry[0] == "tc", "tabbed": tabbed})
    return result


def suggestions(rows):
    """Offer blank *locations*. A human chooses which rules to pass to make."""
    here = Path(__file__).resolve()
    rules = here.parents[1]/"engine/src/word-fields.json"
    if not rules.is_file():
        rules = here.parents[3]/"src/word-fields.json"
    schema = json.loads(rules.read_text(encoding="utf-8"))
    pattern = re.compile(schema["blankPattern"])
    candidates = []

    def signed(value):
        return any(k in value for k in schema["protected"])

    def sign_context(s, prior):
        # Tabs split the text blocks but leave the most recent label active.
        for part in re.split(r"[，。；、！？\t\n_＿]+| {2,}|　{2,}", s):
            text = part.strip()
            if signed(text):
                prior = True
            elif ":" in text or "：" in text or text in schema["labels"]:
                prior = False
        return prior

    def tidy(value):
        return " ".join(value.strip().rstrip(":：").split())

    sequence = Counter()
    table_labels = {}
    seen = set()

    def numbered(name):
        sequence[name] += 1
        return name+" "+str(sequence[name])

    def neighbor(r):
        tc = r["p"].parentNode
        tbl = tc.parentNode.parentNode
        if tbl not in seen:
            seen.add(tbl)
            heads = []
            for tr in direct(tbl, "tr"):
                row = direct(tr, "tc")
                titles = [tidy(joined(c)) for c in row]
                if len(row) >= 3 and titles[0] in schema["numbered"] and all(titles[1:]):
                    heads = titles
                    continue
                line = heads and len(heads) == len(row) and re.fullmatch(r"[0-9]{1,4}[.、]?", titles[0])
                for i, cell in enumerate(row[1:], 1):
                    value = heads[i] if line else titles[i-1]
                    if (len(direct(cell, "p")) == 1 and not continuation(cell) and len(value) <= 20
                            and NAME.fullmatch(value) and not value.isdecimal()):
                        table_labels[cell] = numbered(value) if line else value
        return table_labels.get(tc, "")

    heading = ""
    prior = False
    tab_label = ""
    for i, r in enumerate(rows):
        text = r["text"]
        blocked = prior and r["tabbed"]
        next_tab = i+1 < len(rows) and rows[i+1]["tabbed"]
        prior = next_tab and sign_context(text, blocked)
        linked, tab_label = tab_label, ""
        if marker(text) or len(text) > 5000:
            heading = ""
            continue
        left = ""
        if linked:
            left = linked
            heading = ""
        elif r["cell"]:
            left = neighbor(r)
            heading = ""
        elif re.fullmatch("[_＿]+", text.strip()):
            left = numbered(heading) if heading else ""
        elif text.strip():
            title = text.strip()
            matched = re.match(r"^(?:[一二三四五六七八九十]+、|\d+[、.])\s*(.*)$", title)
            key = tidy(matched[1] if matched else title if title.endswith(("：", ":")) else "")
            heading = key if len(key) <= 16 and NAME.fullmatch(key) else ""
        if signed(left) or (blocked and not pattern.search(text) and sign_context(text, True)):
            continue
        if not text.strip() and left:
            candidates.append({"name": left, "id": r["id"], "blank": True})
        elif text.rstrip().endswith(("：", ":")) and tidy(text) in schema["labels"] and not signed(text):
            if next_tab and re.match(r"^\s*[_＿]{2}", rows[i+1]["text"]):
                tab_label = tidy(text)
            else:
                candidates.append({"name": tidy(text), "id": r["id"], "afterLabel": text.rstrip()})
        elif text:
            pos = 0
            for found in pattern.finditer(text):
                blocked = sign_context(text[pos:found.start()], blocked)
                pos = found.end()
                if blocked:
                    continue
                before = re.split(r"[，。；、！？\t\n_＿]| {2,}|　{2,}", text[:found.start()])[-1]
                label = tidy(before)
                if signed(label):
                    continue
                name = next((k for k in schema["labels"] if label == k or label.endswith((" "+k, "）"+k))), "")
                suffix = text[found.end():].lstrip()
                right = next((v for k, v in schema["bySuffix"].items() if not label and suffix.startswith(k)), "")
                name = schema["byPrefix"].get(label) or name or right or (label if len(label) <= 16 and NAME.fullmatch(label) else left)
                if not name and signed(text):
                    continue
                raw = found[0]
                # Non-overlapping occurrence is local to the paragraph, not
                # global to the document. Never guess which repeat was intended.
                nth = text[:found.start()].count(raw)+1
                candidates.append({"name": name or "填写项"+str(len(candidates)+1), "id": r["id"],
                                   "find": raw, "occurrence": nth})
                if len(candidates) >= 500:
                    break
        if len(candidates) >= 500:
            break
    return candidates


def slots(rows):
    entries = []
    for r in rows:
        s = r["text"]
        for m in SLOT.finditer(s):
            key = m[1]
            token(key)
            check(not s[:m.start()].endswith("{") and not s[m.end():].startswith("}"), "标记多了花括号。")
            entries.append((r, m.start(), m.end(), key))
        check(not marker(SLOT.sub("", s)), "书写有误或标记跨越图片或换行，位置 "+r["id"])
    check(len(entries) <= 500 and len({x[3] for x in entries}) <= 100, "最多 100 项、500 处。")
    return entries


def mapping(rows, rules):
    check(isinstance(rules, list) and len(rules) <= 500, "请使用字段定位数组。")
    by_id = {r["id"]: r for r in rows}
    for rule in rules:
        check(isinstance(rule, dict) and set(rule) <= {"id", "find", "name", "occurrence", "all", "blank", "afterLabel"})
        check(all(rule[k] is True for k in ("all", "blank") if k in rule),
              "all 和 blank 仅在明确全部替换或填写空白时设为 true。")
        key = token(rule.get("name"))
        local = rule.get("id")
        check(local is None or isinstance(local, str) and local in by_id, "找不到指定位置。")
        candidates = rows if local is None else [by_id[local]]
        if "afterLabel" in rule:
            label = rule["afterLabel"]
            check(local and set(rule) == {"id", "afterLabel", "name"} and isinstance(label, str)
                  and label.endswith(("：", ":")) and label == by_id[local]["text"].rstrip(),
                  "标签后已有内容或名称不符，请重新检查。")
            yield by_id[local], len(label), len(by_id[local]["text"]), key
            continue
        if rule.get("blank") is True:
            check(local and not by_id[local]["text"].strip() and set(rule) == {"id", "blank", "name"},
                  "空白定位必须指定一个实际为空的位置。")
            yield by_id[local], 0, len(by_id[local]["text"]), key
            continue
        raw = rule.get("find")
        check(isinstance(raw, str) and raw and len(raw) <= 5000 and not marker(raw),
              "请指定要替换的完整文字。")
        matches = []
        for row in candidates:
            for m in re.finditer(re.escape(raw), row["text"]):
                matches.append((row, m.start(), m.end(), key))
                check(len(matches) <= 500, "匹配过多，请缩小范围。")
        check(matches, "原稿没有匹配位置，请再次核对。")
        one = rule.get("occurrence")
        if rule.get("all") is True:
            check(one is None)
            yield from matches
        else:
            check(len(matches) == 1 or one is not None, "出现多次，请按位置、出现次序或明确全部联动。")
            if one is None:
                one = 1
            check(type(one) is int and 1 <= one <= len(matches), "出现次序超出范围。")
            yield matches[one - 1]


def names(entries):
    return dict(Counter(item[3] for item in entries))


def filled(entries, values):
    check(isinstance(values, dict) and set(values) == set(names(entries)),
          "数据字段不全或有多余字段。用 inspect 查看名称，确需留空请明确传空字符串。")
    count = 0
    for r, start, end, key in entries:
        v = values[key]
        check(isinstance(v, str) and not marker(v) and not re.search(r"[\x00-\x08\x0b-\x1f\ufffe\uffff\ud800-\udfff]", v),
              "请输入纯文字，编号也用字符串，不能包含填写标记。")
        size = len(v.encode("utf-16-le")) // 2
        count += size
        check(size <= 5000 and count <= 200000, "单项上限 5000 个字符，重复展开后上限 20 万。")
        yield r, start, end, v

def wnode(node, tag):
    return node.ownerDocument.createElementNS(node.namespaceURI, (node.prefix + ":" if node.prefix else "") + tag)


def set_piece(node, value):
    doc, parent = node.ownerDocument, node.parentNode
    for part in re.split(r"([\n\t])", value):
        if part == "\n" or part == "\t":
            new = wnode(node, "br" if part == "\n" else "tab")
        else:
            new = node.cloneNode(False)
            new.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve")
            new.appendChild(doc.createTextNode(part))
        parent.insertBefore(new, node)
    parent.removeChild(node)


def replace(edits):
    by_id = {}
    for row, a, b, insert in edits:
        by_id.setdefault(row["id"], (row, []))[1].append((a, b, insert))
    for row, selections in by_id.values():
        nodes = row["nodes"]
        if not nodes:
            # A single empty formatted run carries the intended font of
            # the cell. Avoid borrowing controls, hidden runs or drawings.
            p = row["p"]
            runs = direct(p, "r")
            if (len(runs) == 1 and all(n.nodeType != n.ELEMENT_NODE or
                                      (n.namespaceURI == p.namespaceURI and n.localName == "rPr")
                                      for n in runs[0].childNodes)
                    and not any(n.localName in ("vanish", "webHidden", "specVanish")
                                for n in p.getElementsByTagName("*"))):
                run = runs[0]
            else:
                run = wnode(p, "r")
                p.appendChild(run)
            nodes.append(wnode(run, "t"))
            run.appendChild(nodes[0])
        pieces = list(map(content, nodes))
        expect = row["text"]
        limit = len(expect)
        for a, b, insert in sorted(selections, reverse=True):
            check(0 <= a <= b <= limit and (a != b or len(selections) == 1),
                  "所选位置重叠或重复。")
            expect = expect[:a]+insert+expect[b:]
            limit = a
            position, placed = 0, False
            for i, piece in enumerate(pieces):
                end = position + len(piece)
                if end > a or i == len(pieces)-1:
                    pieces[i] = piece[:max(0, a-position)] + ("" if placed else insert) + piece[max(0, b-position):]
                    placed = True
                    if end >= b:
                        break
                position = end
        check("".join(pieces) == expect, "分段复核失败。")
        for node, piece in zip(nodes, pieces):
            if content(node) != piece:
                set_piece(node, piece)


def visible(doc):
    ns = doc.documentElement.namespaceURI
    control = {"cr": "\n", "br": "\n", "tab": "\t"}
    return ["".join(content(n) if n.localName == "t" else control.get(n.localName, "")
                    for n in p.getElementsByTagNameNS(ns, "*") if n.parentNode.localName == "r")
            for p in doc.getElementsByTagNameNS(ns, "p")]


def publish(source, dest, doc, types, primary, field_count):
    check(not dest.exists() and not dest.is_symlink(), "目标文件已存在，请另取文件名。")
    ctype = DOC.format("template" if dest.suffix.lower() == ".dotx" else "document")
    updates = {BODY: doc.toxml(encoding="utf-8")}
    if primary.getAttribute("ContentType") != ctype:
        primary.setAttribute("ContentType", ctype)
        updates[TYPES] = types.toxml(encoding="utf-8")
    with tempfile.TemporaryDirectory(dir=dest.parent) as temp:
        out = Path(temp) / "new"
        with ZipFile(out, "x") as z:
            for info in source.infolist():
                path = info.filename
                z.writestr(path, updates[path] if path in updates else source.read(path), compress_type=info.compress_type)
        check(out.stat().st_size <= 120*MB)
        with ZipFile(out) as z:
            copy, _, _ = read_doc(z, dest.suffix.lower())
            check(z.namelist() == source.namelist() and all(z.read(n) == source.read(n)
                  for n in source.namelist() if n not in updates), "未选部件发生变化。")
            check(visible(copy) == visible(doc) and names(slots(blocks(copy))) == field_count,
                  "输出文件的段落或标记复核失败。")
        os.link(out, dest)  # Atomic publication with no overwrite, even on a race.


def main():
    parser = argparse.ArgumentParser(description="共用 Word 模板工具")
    sub = parser.add_subparsers(dest="action", required=True)
    for mode in ("inspect", "make", "fill"):
        p = sub.add_parser(mode)
        p.add_argument("source", type=Path)
        if mode == "inspect":
            p.add_argument("--blocks", action="store_true", help="显示本机原文，用于按位置标记")
            p.add_argument("--suggest", action="store_true", help="列出空白位置的候选规则，核对后再交给 make")
        else:
            p.add_argument("--out", type=Path, required=True)
            if mode == "make":
                p.add_argument("--map", type=Path, help="映射 JSON，不传时使用原稿的填写标记")
            else:
                p.add_argument("--values", type=Path, required=True)
    args = parser.parse_args()
    check(args.source.is_file() and args.source.stat().st_size <= 120*MB, "请选择 120 MB 以内的文件。")
    suffix = args.source.suffix.lower()
    check(suffix in (".docx", ".dotx"), "旧版 DOC 请先保留原件并另存为 DOCX。")
    with ZipFile(BytesIO(args.source.read_bytes())) as z:
        doc, types, primary = read_doc(z, suffix)
        source = blocks(doc)
        entries = slots(source)
        if args.action == "inspect":
            result = {"fields": names(entries), "positions": len(entries), "blocks": len(source)}
            if args.suggest:
                result["suggestions"] = suggestions(source)
            if args.blocks:
                result["source"] = [{k: row[k] for k in ("id", "text", "cell")} for row in source]
            return result
        make = args.action == "make"
        check(args.out.suffix.lower() == (".dotx" if make else ".docx"),
              "模板请保存为 .dotx，填报件请保存为 .docx。")
        if make:
            rules = data_file(args.map) if args.map else []
            replacements = list(mapping(source, rules))
            check(len(replacements) <= 500, "填写位置过多。")
            replace(replacements)
            final = slots(blocks(doc))
            check(len(final) == len(entries)+len(replacements), "请勿改动已有的填写标记。")
            check(final, "尚未找到填写标记。")
            expected = names(final)
        else:
            check(entries, "未找到填写标记，请先制作模板。")
            replace(filled(entries, data_file(args.values)))
            expected = {}
        publish(z, args.out, doc, types, primary, expected)
        return {"fields": expected if make else names(entries), "positions": len(final if make else entries),
                "verified": True, "format": args.out.suffix.lower()}


if __name__ == "__main__":
    try:
        print(json.dumps(main(), ensure_ascii=False))
    except (ValueError, OSError, BadZipFile, ExpatError, RecursionError, RuntimeError, KeyError) as exc:
        sys.exit("模板处理未完成，未替换原件。"+str(exc))
