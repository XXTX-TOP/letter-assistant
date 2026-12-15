"""Collect text-layer evidence from controlled, synthetic layout PDFs."""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
from itertools import zip_longest
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import unicodedata
from tempfile import TemporaryDirectory

import fitz

import samples


ENGINES = ("preview", "word", "wps", "libreoffice")
require = samples.require
SCHEMA = """
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS measurements(
 id INTEGER PRIMARY KEY, sample TEXT, doc_sha TEXT, dataset TEXT,
 engine TEXT, version TEXT, pdf_sha TEXT, summary TEXT, recorded_at TEXT DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(sample,doc_sha,engine,version,pdf_sha));
CREATE TABLE IF NOT EXISTS pages(
 measurement INTEGER REFERENCES measurements(id), page INTEGER, width REAL, height REAL,
 rotation INTEGER, line_count INTEGER, PRIMARY KEY(measurement,page));
CREATE TABLE IF NOT EXISTS lines(
 measurement INTEGER REFERENCES measurements(id), page INTEGER, line INTEGER,
 x0 REAL,y0 REAL,x1 REAL,y1 REAL, baseline REAL, PRIMARY KEY(measurement,page,line));
CREATE TABLE IF NOT EXISTS characters(
 measurement INTEGER REFERENCES measurements(id), seq INTEGER, page INTEGER, line INTEGER,
 x REAL,y REAL,x0 REAL,y0 REAL,x1 REAL,y1 REAL, font TEXT, size REAL,
 body_offset INTEGER, glyph TEXT, PRIMARY KEY(measurement,seq));
"""


def alignment_detail(text, start, body, after, indices, chars):
    """One-based offsets within the normalized body or its following anchor. Never log PDF text."""
    detail = dict(expectedBodyChars=len(body), charsBeforeAnchor=None, reason=None,
                  segment=None, firstDifference=None, pdfPage=None)
    if start < 0:
        return dict(detail, reason="未定位主送称呼后的正文起点", segment="greeting")
    expected = body+after
    if text.startswith(expected, start):
        return dict(detail, charsBeforeAnchor=len(body))
    anchor = text.find(after, start)
    if anchor >= 0:
        detail["charsBeforeAnchor"] = anchor-start
    offset = next(i for i, char in enumerate(expected) if start+i >= len(text) or text[start+i] != char)
    pos = start+offset
    in_body = offset < len(body)
    return dict(detail, reason="PDF 正文与草稿未精确对齐" if in_body else "PDF 正文后的定位文字未精确对齐",
                segment="body" if in_body else "afterBody", firstDifference=offset+1 if in_body else offset-len(body)+1,
                pdfPage=chars[indices[pos]][0] if pos < len(indices) else None)


def read_pdf(file, draft, v):
    # Keep the PDF's reading order and text-line boundaries. Record glyph origins in points.
    pages, lines, chars, evidence = [], [], [], []
    flags = fitz.TEXTFLAGS_RAWDICT & ~fitz.TEXT_PRESERVE_IMAGES
    with (fitz.open(stream=file, filetype="pdf") if isinstance(file, bytes) else fitz.open(file)) as pdf:
        require(pdf.is_pdf and not pdf.needs_pass and 0 < len(pdf) <= 500, "需要可读的合成 PDF")
        for page in pdf:
            n, line, offset = page.number + 1, 0, len(chars)
            for block in page.get_text("rawdict", flags=flags)["blocks"]:
                for row in block.get("lines", ()):
                    first = len(chars)
                    for span in row["spans"]:
                        for c in span["chars"]:
                            chars.append((n, line+1, *c["origin"], *c["bbox"], span["font"], span["size"], c["c"]))
                    if len(chars) > first:
                        line += 1
                        lines.append((n, line, *row["bbox"], chars[first][3]))
            pages.append((n, page.cropbox.width, page.cropbox.height, page.rotation, line))
            # Retain counters and non-body changes without adding unrelated strings to the report.
            text = unicodedata.normalize("NFC", "".join(c[-1] for c in chars[offset:]))
            text = " ".join(re.sub(r"[\u200b\ufeff\u00ad]", "", text).split())
            content = re.sub(r"第\d+页共\d+页", "", "".join(text.split()))
            usable = bool(content) and "\ufffd" not in text and "\x00" not in text
            evidence.append(dict(visiblePt=[round(page.rect.width, 3), round(page.rect.height, 3)],
                                 textSha256=sha256(text.encode()).hexdigest() if usable else None))
    # Match exact text only. Remove spacing introduced by PDF export and the known page counter.
    indices = [i for i, c in enumerate(chars) if not c[-1].isspace() and c[-1] not in ("\u200b", "\ufeff", "\u00ad")]
    raw = "".join(chars[i][-1] for i in indices)
    require(len(raw) == len(indices), "PDF 存在多码元字形，无法可靠定位")
    skip = {i for m in re.finditer(r"第\d+页共\d+页", raw) for i in range(*m.span())}
    indices = [i for j, i in enumerate(indices) if j not in skip]
    text = "".join(chars[i][-1] for i in indices)
    require(all(anchor in text for anchor in ("工作联系函", "LAB-2026-04-007", draft["to"], draft["subject"])),
            f"PDF 共 {len(pages)} 页，未找到完整合成标识、编号、主送和主题，需核对 PDF 来源及文字层")
    body = draft["body"].replace("\n", "")
    greeting = draft["to"]+"："
    start = text.find(greeting)
    start = start + len(greeting) if start >= 0 else -1
    after = draft["closing"]
    if draft["blocks"]:
        block = draft["blocks"][0]
        after = "专业：" if block["kind"] == "point" else block["caption"]
    alignment = alignment_detail(text, start, body, after, indices, chars)
    aligned = alignment["reason"] is None
    offsets = {idx: i for i, idx in enumerate(indices[start:start+len(body)])} if aligned else {}
    # Only persist text that exactly matches the expected body, never unrelated PDF strings.
    rows, fonts = [], defaultdict(set)
    for i, c in enumerate(chars):
        offset = offsets.get(i)
        glyph = body[offset] if offset is not None else None
        if glyph is not None:
            script = "cjk" if "\u3400" <= glyph <= "\u9fff" else "latin" if glyph.isascii() else "other"
            fonts[script].add(c[-3])
        rows.append((i, *c[:-1], offset, glyph))

    def location(target):
        pos = text.rfind(target)
        if pos < 0 or pos < (start + len(body) if aligned else max(start, text.find(draft["subject"]))):
            return None
        first, last = (chars[indices[k]] for k in (pos, pos+len(target)-1))
        return [first[0], last[0], round(first[2], 3), round(first[3], 3)]

    sign = dict(closing=location(draft["closing"]), attachment=location("附件："+draft["attachment"]),
                issuer=location(draft["org"]), branch=location(draft["branch"]), date=location("2026年4月6日"))
    missing = [key for key, value in sign.items() if value is None]
    split = isolated = closing_after = signature_only = None
    notes = []
    if any(not p["textSha256"] for p in evidence):
        notes.append("部分页面无可靠文字层或仅有页码，请目视复核")
    if not aligned:
        notes.append("正文无法精确对齐，核对缺字、换行、页脚及文字层顺序，跳过位置比较")
    if missing:
        notes.append("复核缺失或提取顺序异常的尾部项目 " + ", ".join(missing))
    if all(sign[key] for key in ("issuer", "branch", "date")):
        split = len({p for key in ("issuer", "branch", "date") for p in sign[key][:2]}) > 1
        if split:
            notes.append("署名与日期跨页，检查落款段中不分页和剩余高度")
        # Only the normalized PDF text layer is observable. Do not infer an empty
        # page from missing body offsets, especially when there are pictures.
        if aligned and not draft["blocks"]:
            last_text = "".join(chars[i][-1] for i in indices if chars[i][0] == len(pages))
            signature_only = len(pages) > 1 and last_text == draft["org"] + draft["branch"] + "2026年4月6日"
    if offsets and not draft["blocks"] and sign["closing"]:
        closing_after = sign["closing"][0] > chars[max(offsets)][0]
    if sign["closing"] and sign["date"]:
        isolated = sign["date"][1] != sign["closing"][0]
        if isolated:
            notes.append("结语与日期不在同一页，复查结语、附件和落款留位")
        if aligned and not draft["blocks"] and chars[max(offsets)][0] != sign["closing"][0]:
            notes.append("结语未跟随正文末行，复查末页是否孤立落款")
    for script, requested in (("cjk", v["font"]), ("latin", v["latin"])):
        observed = fonts.get(script, set())
        if any(name.split("+")[-1].casefold() != requested.casefold() for name in observed):
            notes.append(f"核实 {requested} 的字体别名或替代字体，以 PDF 实际字体名为线索")
    if any(page[3] for page in pages):
        notes.append("页面带旋转标记，坐标为未旋转页面内的点值")
    summary = dict(pages=len(pages), lines=len(lines), characters=len(rows), matchedBodyChars=len(offsets),
                   alignment=alignment, closingAfterBodyPage=closing_after, signatureOnlyLastPage=signature_only,
                   pageEvidence=evidence, pageBoxes=[list(p[1:4]) for p in pages], bodyFonts={k: sorted(vals) for k, vals in fonts.items()},
                   signature=sign, signatureSplit=split, closingSeparated=isolated, missing=missing, notes=list(dict.fromkeys(notes)))
    return summary, pages, lines, rows


def save(db, sample, engine, version, pdf):
    sid = sample["id"]
    draft = samples.letter(sample["variables"])
    data = pdf.read_bytes()
    pdf_sha = sha256(data).hexdigest()
    summary, pages, lines, chars = read_pdf(data, draft, sample["variables"])
    key = (sid, sample["sha256"], engine, version, pdf_sha)
    previous = db.execute("SELECT id,summary FROM measurements WHERE sample=? AND doc_sha=? AND engine=? "
                          "AND version=? AND pdf_sha=?", key).fetchone()
    if previous:
        saved = json.loads(previous[1])
        # Only augment legacy measurements after rereading the exact PDF. Preserve historic rows.
        if "pageEvidence" not in saved and saved["pageBoxes"] == summary["pageBoxes"]:
            saved["pageEvidence"] = summary["pageEvidence"]
            with db:
                db.execute("UPDATE measurements SET summary=? WHERE id=?",
                           (json.dumps(saved, ensure_ascii=False), previous[0]))
        return previous[0], saved, pdf_sha
    with db:
        row = db.execute("INSERT INTO measurements(sample,doc_sha,engine,version,pdf_sha,dataset,summary) "
                         "VALUES (?,?,?,?,?,?,?)", (*key, sample["dataset"], json.dumps(summary, ensure_ascii=False)))
        for table, records in (("pages", pages), ("lines", lines), ("characters", chars)):
            marks = ",".join("?" for _ in range(len(records[0])+1))
            db.executemany(f"INSERT INTO {table} VALUES ({marks})", ((row.lastrowid, *r) for r in records))
    return row.lastrowid, summary, pdf_sha


def body_rows(db, measurement):
    return db.execute("SELECT page,line,x,y,x0,x1,font,size FROM characters WHERE measurement=? "
                      "AND body_offset IS NOT NULL ORDER BY body_offset", (measurement,)).fetchall()


def average(values):
    return round(sum(values)/len(values), 4) if values else None


def compare_pages(current, baseline):
    """Compare physical pages even if the synthetic body cannot be located."""
    a, b = current["pages"], baseline["pages"]
    extra, missing = list(range(b+1, a+1)), list(range(a+1, b+1))
    geometry, text, unknown, layers = [], [], [], []
    current_pages, base_pages = current.get("pageEvidence", []), baseline.get("pageEvidence", [])
    for i in range(min(a, b)):
        # Old SQLite summaries lack pageEvidence. Never count two absent digests as a match.
        left = current_pages[i] if i < len(current_pages) else {}
        right = base_pages[i] if i < len(base_pages) else {}
        if (current["pageBoxes"][i] != baseline["pageBoxes"][i] or
                (left and right and left["visiblePt"] != right["visiblePt"])):
            geometry.append(i+1)
        if not (left.get("textSha256") and right.get("textSha256")):
            unknown.append(i+1)
            if left and right and bool(left["textSha256"]) != bool(right["textSha256"]):
                layers.append(i+1)
        elif left["textSha256"] != right["textSha256"]:
            text.append(i+1)
    differences = sorted(set(extra + missing + geometry + text + layers))
    return dict(currentPages=a, baselinePages=b, pageDelta=a-b, pageCountEqual=a == b,
                extraPages=extra, missingPages=missing, geometryDifferences=geometry, textDifferences=text,
                unverifiedPages=unknown, textAvailabilityChanges=layers, differentPages=differences,
                firstDifferencePage=differences[0] if differences else None)


def compare(a, b, current, baseline, paragraphs, page_comparison=None):
    # No fuzzy alignment of repeated synthetic text. A missing character invalidates the comparison.
    if not a or len(a) != len(b) or sum(map(len, paragraphs)) != len(a):
        return None
    different = set((page_comparison or compare_pages(current, baseline))["differentPages"])
    for key, left in current["signature"].items():
        right = baseline["signature"][key]
        if left != right:
            different.update(page for val in (left, right) if val for page in range(val[0], val[1]+1))
    x_errors = []
    for u, v in zip(a, b):
        if u[0] == v[0]:
            x_errors.append(abs(u[2]-v[2]))
        if (u[0] != v[0] or u[6].split("+")[-1] != v[6].split("+")[-1] or abs(u[7]-v[7]) > 0.01
                or abs(u[2]-v[2]) > 0.01 or abs(u[3]-v[3]) > 0.01):
            different.update((u[0], v[0]))

    def by_line(data):
        groups = {}
        for i, glyph in enumerate(data):
            groups.setdefault(glyph[:2], []).append(i)
        return {(ids[0], ids[-1]): page for (page, _), ids in groups.items()}

    la, lb = by_line(a), by_line(b)
    for start, _ in la.keys() ^ lb.keys():
        different.update((a[start][0], b[start][0]))
    common = [span for span, page in la.items() if lb.get(span) == page]
    y_errors = [abs(a[i][3]-b[i][3]) for i, _ in common]
    widths = [abs((a[j][5]-a[i][4])-(b[j][5]-b[i][4])) for i, j in common]
    ca, cb = Counter(la.values()), Counter(lb.values())
    page_lines = [dict(page=i, actual=ca[i], baseline=cb[i], delta=ca[i]-cb[i])
                  for i in range(1, 1+max(current["pages"], baseline["pages"]))]
    para_matches, pos, ends = 0, 0, set()
    for p in paragraphs:
        end = pos + len(p)-1
        para_matches += int(all(a[i][0] == b[i][0] for i in range(pos, end+1)))
        ends.add(end)
        pos = end+1
    wraps_a, wraps_b = {j for _, j in la}-ends, {j for _, j in lb}-ends
    return dict(firstDifferencePage=min(different) if different else None, differentPages=sorted(different),
                pageCountEqual=current["pages"] == baseline["pages"],
                pageDelta=current["pages"]-baseline["pages"], bodyLinesByPage=page_lines,
                matchingParagraphs=para_matches, paragraphs=len(paragraphs),
                matchingWraps=len(wraps_a & wraps_b), observedWraps=len(wraps_a | wraps_b),
                comparableChars=len(x_errors), meanAbsXPt=average(x_errors), comparableLines=len(common),
                meanAbsBaselinePt=average(y_errors), meanAbsLineWidthPt=average(widths))

PREVIEW = """
require('./tests/hosted-only.cjs');
const {chromium} = require('playwright-core');
const {prepare} = require('./src/engine.cjs');
const {pathToFileURL} = require('node:url');
const requests = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const records = [];
  try {
    const page = await browser.newPage({offline:true, viewport:{width:1380,height:900}});
    const issues = [];
    page.on('pageerror', error => issues.push(error.message));
    await page.goto(pathToFileURL(require('node:path').resolve('dist/LetterAssistant.html')).href);
    await page.waitForSelector('#sheets .paper');
    for (const [id,inputSha256,data] of requests) {
      const pages = await page.evaluate(async draft => {
        restore(draft);
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        render();
        await new Promise(requestAnimationFrame);
        // Pagination is complete. Materialize off-screen frames before measuring their text.
        const frames = [...document.querySelectorAll('#sheets > .frame')];
        const visibility = frames.map(frame => frame.style.contentVisibility);
        frames.forEach(frame => {frame.style.contentVisibility='visible'});
        await new Promise(requestAnimationFrame);
        const captured = [...document.querySelectorAll('#sheets .paper')].map(sheet => {
          // The synthetic corpus is BMP-only. Read actual glyph boxes without editing the text.
          const range = document.createRange();
          const scale = sheet.getBoundingClientRect().width / sheet.offsetWidth;
          const lineEnds = [];
          let body = '';
          for (const para of sheet.querySelectorAll('[data-offset]')) {
            let center = null;
            const height = parseFloat(getComputedStyle(para).lineHeight) * scale;
            const iter = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
            for (let node; (node=iter.nextNode()); ) {
              for (let i=0; i<node.length; ++i) {
                range.setStart(node,i); range.setEnd(node,i+1);
                const box = range.getBoundingClientRect();
                if (!(box.height>0 && height>0)) throw Error('Body glyph has no layout box');
                const middle = (box.top+box.bottom)/2;
                if (center===null || Math.abs(middle-center)>height/2) {
                  center = middle;
                  lineEnds.push(body.length);
                }
                body += node.data[i];
                lineEnds[lineEnds.length-1] = body.length;
              }
            }
          }
          return {
            body,lineEnds,
            signature:[...sheet.querySelectorAll('.sigline')].map(node => node.textContent),
            closing:sheet.querySelector('[data-source="closing"]')?.textContent || '',
            attachment:sheet.querySelector('[data-source="attachment"]')?.textContent || '',
            footer:sheet.querySelector('.pagenum')?.textContent.replace(/\\s/g,'') || ''
          };
        });
        frames.forEach((frame,i) => {frame.style.contentVisibility=visibility[i]});
        return captured;
      }, prepare(data).d);
      records.push({id,inputSha256,pages});
    }
    if (issues.length) throw Error('Browser preview error');
    process.stdout.write(JSON.stringify({browser:browser.version(),records}));
  } finally {await browser.close()}
})().catch(error => {console.error(error.message);process.exitCode=1});
"""


def convert_window(files, target):
    require(0 < len(files) <= 100, "每组转换仅允许 1 至 100 份文件")
    target.mkdir(parents=True, exist_ok=True)
    require(not any(target.iterdir()), "托管实验需要新的 PDF 目录")
    for i in range(0, len(files), 20):
        with TemporaryDirectory(prefix="layout-lab-") as profile:
            subprocess.run(["soffice", "-env:UserInstallation="+Path(profile).as_uri(), "--headless",
                            "--convert-to", "pdf", "--outdir", str(target), *files[i:i+20]],
                           check=True, stdout=subprocess.DEVNULL, timeout=70)


def render_lab(args, selected, originals):
    folder = args.manifest.parent
    requests, files = [], []
    for row in selected:
        sid = row["id"]
        require(re.fullmatch(r"layout-[0-9]{5}", sid) and 1 <= int(sid[-5:]) <= 57000, "编号超出实验范围")
        require(row == samples.record(int(sid[-5:]), folder, None), "转换前合成样本复核失败")
        files.append(folder/row["file"])
        requests.append([sid, row["inputSha256"], samples.letter(row["variables"])])
    convert_window(files, args.pdf_dir)
    convert_window([folder/"originals"/item["file"] for item in originals], args.db.parent/"original-pdf")
    browser = subprocess.run(["node", "-e", PREVIEW], input=json.dumps(requests, ensure_ascii=False),
                             text=True, encoding="utf-8", stdout=subprocess.PIPE, check=True, timeout=180, cwd=samples.ROOT)
    preview = json.loads(browser.stdout)
    preview["scope"] = "synthetic-draft-before-experimental-ooxml"
    preview["editorSha256"] = sha256((samples.ROOT/"dist/LetterAssistant.html").read_bytes()).hexdigest()
    with (args.db.parent/"draft-pages.json").open("x", encoding="utf-8") as stream:
        json.dump(preview, stream, ensure_ascii=False, indent=2)
    return {row["id"]: row for row in preview["records"]}


def draft_diagnostic(db, row, sample, preview):
    # Draft preview uses the product template, not the XML overrides in the laboratory DOCX.
    panels = preview["pages"]
    draft = samples.letter(sample["variables"])
    text = [p["body"] for p in panels]
    sign = [draft["org"], draft["branch"], "2026年4月6日"]
    complete = bool(panels) and preview["inputSha256"] == sample["inputSha256"] and (
        "".join(text) == draft["body"].replace("\n", "") and panels[-1]["signature"] == sign
        and all(p["footer"] == f"第{i}页共{len(panels)}页" for i, p in enumerate(panels, 1)))
    result = dict(inputSha256=sample["inputSha256"], draftPages=len(panels), complete=complete, comparable=False)
    if not complete:
        return dict(result, reason="预览来源、正文、落款或页码不完整")
    measured = row.get("measurement") or {}
    if measured.get("pages") is not None:
        result["pageCountEqual"] = len(text) == measured["pages"]
    if not measured.get("matchedBodyChars"):
        reason = measured.get("alignment", {}).get("reason")
        return dict(result, reason=reason or "缺少可定位的 PDF 正文")
    actual = [[] for _ in range(measured["pages"])]
    for number, glyph in db.execute("SELECT page,glyph FROM characters WHERE measurement=? "
                                    "AND body_offset IS NOT NULL ORDER BY body_offset", (row["measurementId"],)):
        actual[number-1].append(glyph)
    actual = ["".join(letters) for letters in actual]
    if "".join(actual) != "".join(text):
        return dict(result, reason="正文定位记录与预览不符")
    preview_first = next(n for n, letters in enumerate(text, 1) if letters)
    pdf_first = next(n for n, letters in enumerate(actual, 1) if letters)
    # A trailing page with only a closing, signature or attachment changes
    # the page count and tail diagnostics, but contains no body text.
    pairs = zip_longest(text, actual, fillvalue="")
    different = [n for n, (left, right) in enumerate(pairs, 1) if left != right]
    return dict(result, comparable=True, differentBodyPages=different,
                firstBodyDifferencePage=different[0] if different else None,
                previewFirstBodyPage=preview_first, pdfFirstBodyPage=pdf_first, bodyStartsLater=pdf_first > preview_first,
                datePageEqual=measured["signature"]["date"][1] == len(text) if measured["signature"]["date"] else None)


def lab_statistics(rows, dataset):
    selected = [r for r in rows if r["dataset"] == dataset]
    measured = [r["measurement"] for r in selected if r.get("measurement")]
    pairs = [r["draftDiagnostic"] for r in selected if r["draftDiagnostic"]["comparable"]]
    return dict(distinctInputs=len({r["draftDiagnostic"]["inputSha256"] for r in selected}),
                completeDrafts=sum(r["draftDiagnostic"]["complete"] for r in selected),
                exactPdfBodies=sum(m["matchedBodyChars"] > 0 for m in measured), comparableDrafts=len(pairs),
                equalPageCounts=sum(p["pageCountEqual"] for p in pairs),
                equalBodyPages=sum(p["firstBodyDifferencePage"] is None for p in pairs),
                datePagesCompared=sum(p["datePageEqual"] is not None for p in pairs),
                equalDatePages=sum(p["datePageEqual"] is True for p in pairs),
                missingTail=sum(bool(m["missing"]) for m in measured),
                fontWarnings=sum(any("字体别名" in note for note in m["notes"]) for m in measured))


def compare_lines(db, measurement, panels, body):
    """End positions count body characters only. Never count explicit paragraph breaks as wraps."""
    pdf = [[] for _ in range(measurement["pages"])]
    last_page, baseline = None, None
    chars = db.execute("SELECT page,y,body_offset FROM characters WHERE measurement=? AND body_offset IS NOT NULL "
                       "ORDER BY body_offset", (measurement["measurementId"],))
    for page, y, offset in chars:
        # A single physical line can consist of multiple font runs or PDF text objects.
        if page != last_page or abs(y-baseline) > 1:
            last_page, baseline = page, y
            pdf[page-1].append(offset+1)
        else:
            pdf[page-1][-1] = offset+1
    preview, pos = [], 0
    for sheet in panels:
        ends = sheet["lineEnds"]
        require(ends == sorted(set(ends)) and (ends[-1] if ends else 0) == len(sheet["body"]), "预览行尾异常")
        preview.append([pos+n for n in ends])
        pos += len(sheet["body"])
    a = [n for sheet in preview for n in sheet]
    b = [n for sheet in pdf for n in sheet]
    require(a and b and a[-1] == b[-1] == pos, "正文行位置未对齐")
    paragraph_ends, pos = set(), 0
    for p in body.splitlines():
        pos += len(p)
        paragraph_ends.add(pos)
    wraps_a, wraps_b = set(a)-paragraph_ends, set(b)-paragraph_ends
    first = next((i+1 for i in range(max(len(a), len(b))) if a[i:i+1] != b[i:i+1]), None)
    return dict(previewEndsByPage=preview, pdfEndsByPage=pdf, firstDifferentLine=first,
                previewCount=len(a), pdfCount=len(b), sameCount=len(a) == len(b), sameBreaks=a == b, sameLinesByPage=preview == pdf,
                commonWraps=len(wraps_a & wraps_b), observedWraps=len(wraps_a | wraps_b))


def compare_original(db, item, sample, previews):
    preview = previews[sample["id"]]
    sheets = preview["pages"]
    item["stablePreview"] = all(previews[sid]["pages"] == sheets and
                                previews[sid]["inputSha256"] == sample["inputSha256"] for sid in item["variants"])
    diag = draft_diagnostic(db, item, sample, preview)
    if not item["stablePreview"]:
        diag["comparable"] = False
        diag["reason"] = "同一输入的重复预览不稳定"
        item["advice"] = "同一输入的预览不稳定，先检查字体加载和重复排版"
    item["preview"] = diag
    if not diag["comparable"]:
        item["reason"] = diag["reason"]
        return
    measured = item["measurement"]
    draft = samples.letter(sample["variables"])
    item["lines"] = compare_lines(db, dict(measured, measurementId=item["measurementId"]), sheets, draft["body"])
    positions = {}
    for role, expected in (("closing", draft["closing"]), ("attachment", "附件："+draft["attachment"])):
        numbers = [n for n, sheet in enumerate(sheets, 1) if sheet[role] == expected]
        positions[role] = numbers[0] if len(numbers) == 1 else None
    for role in ("issuer", "branch", "date"):
        positions[role] = len(sheets)  # draft_diagnostic checked the three signature lines on the last page.
    pdf_pages = {key: value[:2] if value else None for key, value in measured["signature"].items()}
    matches = {key: pages == [positions[key]]*2 if pages and positions[key] else None
               for key, pages in pdf_pages.items()}
    sign = [matches[k] for k in ("issuer", "branch", "date")]
    item["tail"] = dict(previewPages=positions, pdfPageRanges=pdf_pages, samePages=matches,
                        sameSignature=all(sign) if None not in sign else None)
    if measured["missing"] or None in matches.values():
        item["advice"] = "先复核结语、附件、署名与日期缺项及 PDF 文字层"
    elif measured["signatureSplit"] or measured["closingSeparated"] or not all(matches.values()):
        item["advice"] = "按落款页检查末段留位、结语、附件和日期是否分离"
    elif not item["lines"]["sameBreaks"]:
        item["advice"] = "从首个不同正文行核对两端字体、首行缩进、标点和正文宽度"
    elif diag["firstBodyDifferencePage"]:
        item["advice"] = "换行位置相同，复核首差页的段间距、图表高度和末段预留"


def product_stats(rows, dataset):
    unique = [r for r in rows if r["dataset"] == dataset]
    measured = [r["measurement"] for r in unique if r.get("measurement")]
    pairs = [r for r in unique if r.get("preview", {}).get("comparable")]
    reasons = Counter(r.get("preview", {}).get("reason", "无法读取或比较原件")
                      for r in unique if not r.get("preview", {}).get("comparable"))
    tails = [r["tail"] for r in pairs if r["tail"]["sameSignature"] is not None]
    wraps = [r["lines"] for r in pairs if r["lines"]["observedWraps"]]
    return dict(selected=sum(len(r["variants"]) for r in unique), unique=len(unique), measured=len(measured),
                incomparable=len(unique)-len(pairs), incomparableReasons=dict(reasons),
                repeatedPreviews=sum(len(r["variants"]) > 1 for r in unique),
                bodyStartsLater=sum(r["preview"]["bodyStartsLater"] for r in pairs),
                closingAfterBodyPage=sum(m.get("closingAfterBodyPage") is True for m in measured),
                signatureOnlyLastPage=sum(m.get("signatureOnlyLastPage") is True for m in measured),
                comparable=len(pairs), unstable=sum(r.get("stablePreview") is False for r in unique),
                equalPageCounts=sum(r["preview"]["pageCountEqual"] for r in pairs),
                equalBodyPages=sum(r["preview"]["firstBodyDifferencePage"] is None for r in pairs),
                equalLineCounts=sum(r["lines"]["sameCount"] for r in pairs),
                equalLineBreaks=sum(r["lines"]["sameBreaks"] for r in pairs),
                wrapsCompared=len(wraps), equalWraps=sum(w["commonWraps"] == w["observedWraps"] for w in wraps),
                fontWarnings=sum(any("字体别名" in note for note in m["notes"]) for m in measured),
                signaturesCompared=len(tails), equalSignatures=sum(t["sameSignature"] for t in tails),
                missingTail=sum(bool(m["missing"]) for m in measured),
                signatureSplit=sum(m["signatureSplit"] is True for m in measured),
                closingSeparated=sum(m["closingSeparated"] is True for m in measured))


def product_report(db, args, selected, originals, previews):
    lookup = {row["id"]: row for row in selected}
    records = []
    for source in originals:
        sid = source["id"]
        sample = lookup[sid]
        item = dict(source)
        records.append(item)
        pdf = args.db.parent/"original-pdf"/(sid+".pdf")
        try:
            require(pdf.is_file() and not pdf.is_symlink(), "缺少原始 DOCX 对应的 PDF")
            # The real export may request different fonts from its laboratory variant.
            native = dict(sample, id="original-"+sid, sha256=source["sha256"],
                          variables=sample["variables"] | source["requested"])
            mid, summary, digest = save(db, native, args.engine, args.version, pdf)
            item.update(measurementId=mid, measurement=summary, pdfSha256=digest)
            compare_original(db, item, sample, previews)
        except (OSError, ValueError, RuntimeError) as error:
            item.update(preview=dict(comparable=False), reason=str(error))
    return dict(scope="unchanged-export-vs-same-draft", originals=records,
                datasets={d: product_stats(records, d) for d in ("calibration", "holdout")})


def statistics(rows, dataset):
    subset = [row for row in rows if row["dataset"] == dataset]
    found = [row["measurement"] for row in subset if row.get("measurement")]
    pairs = [row["comparison"] for row in subset if row.get("comparison")]
    physical = [row["pageComparison"] for row in subset if row.get("pageComparison")]

    def ratio(num, den):
        return round(num/den, 6) if den else None

    def total(key):
        return sum(c[key] for c in pairs)

    def weighted(metric, weight):
        return ratio(sum((c[metric] or 0) * c[weight] for c in pairs), total(weight))

    return dict(requested=len(subset), measured=len(found), matched=len(pairs),
                comparisonCoverage=ratio(len(pairs), len(subset)),
                duplicatePdfs=sum(bool(row.get("duplicatePdf")) for row in subset),
                pageCountsCompared=len(physical),
                pageCountMatch=ratio(sum(p["pageCountEqual"] for p in physical), len(physical)),
                unverifiedPages=sum(len(p["unverifiedPages"]) for p in physical),
                differentPages=sum(len((r["comparison"] or r["pageComparison"])["differentPages"])
                                   for r in subset if r.get("pageComparison")),
                paragraphPageMatch=ratio(total("matchingParagraphs"), total("paragraphs")),
                wrapMatch=ratio(total("matchingWraps"), total("observedWraps")),
                comparableChars=total("comparableChars"), meanAbsXPt=weighted("meanAbsXPt", "comparableChars"),
                comparableLines=total("comparableLines"), meanAbsBaselinePt=weighted("meanAbsBaselinePt", "comparableLines"),
                signatureChecked=sum(m["signatureSplit"] is not None for m in found),
                signatureSplit=sum(m["signatureSplit"] is True for m in found))


def smoke(doc, pdf):
    pdf.parent.mkdir(parents=True, exist_ok=True)
    require(not pdf.exists(), "请使用新目录，避免读取旧版 PDF")
    with TemporaryDirectory(prefix="layout-soffice-") as profile:
        subprocess.run(["soffice", "-env:UserInstallation="+Path(profile).as_uri(), "--headless",
                        "--convert-to", "pdf", "--outdir", str(pdf.parent), str(doc)],
                       stdout=subprocess.DEVNULL, check=True, timeout=90)
    require(pdf.is_file(), "LibreOffice 未生成目标 PDF")


def collect(db, args, sample):
    sid = sample["id"]
    folder = args.manifest.parent
    require(re.fullmatch(r"layout-\d{5}", sid) and 1 <= int(sid[-5:]) <= 57000, "样本编号无效")
    require(sample == samples.record(int(sid[-5:]), folder, None), "输入与合成样本的编号、字段或摘要不符")
    pdf = args.pdf_dir/(sid+".pdf")
    result = dict(id=sid, dataset=sample["dataset"], docxSha256=sample["sha256"], comparison=None)
    if args.smoke:
        smoke(folder/sample["file"], pdf)
    if not pdf.is_file() or pdf.is_symlink():
        return dict(result, reason="缺少对应的合成 PDF")
    measurement, summary, pdf_sha = save(db, sample, args.engine, args.version, pdf)
    result.update(measurement=summary, pdfSha256=pdf_sha, measurementId=measurement)
    if args.engine == args.baseline and (not args.baseline_version or args.baseline_version == args.version):
        return dict(result, reason="本次记录基准，尚未比较")
    refs = db.execute("SELECT id,version,pdf_sha,summary FROM measurements WHERE sample=? AND doc_sha=? AND engine=? "
                      "ORDER BY id DESC", (sid, sample["sha256"], args.baseline)).fetchall()
    if args.baseline_version:
        refs = [r for r in refs if r[1] == args.baseline_version]
    if not refs:
        return dict(result, reason="缺少同一 DOCX 对应的基准引擎记录")
    if len({r[1] for r in refs}) != 1:
        return dict(result, reason="存在多个基准版本，请指定 --baseline-version")
    ref, version, digest, baseline = refs[0]
    result.update(baselineVersion=version, baselinePdfSha256=digest, baselineMeasurementId=ref)
    if digest == pdf_sha:
        return dict(result, duplicatePdf=True, reason="两侧 PDF 摘要相同，请核对独立导出来源，暂不计入比较")
    baseline = json.loads(baseline)
    result["pageComparison"] = compare_pages(summary, baseline)
    result["comparison"] = compare(body_rows(db, measurement), body_rows(db, ref), summary, baseline,
                                   samples.paragraphs(sample["variables"]), result["pageComparison"])
    if not result["comparison"]:
        result["reason"] = "至少一侧的合成正文无法精确对齐，仅核对物理页面"
    elif result["pageComparison"]["unverifiedPages"]:
        result["advice"] = "逐页证据不完整，请检查文字层或重新采集旧基准"
    elif result["comparison"]["firstDifferencePage"]:
        result["advice"] = "先检查首个差异页的字体、换行、行网格、段前段后距和落款位置"
    return result


def main():
    parser = argparse.ArgumentParser(description="从合成工作联系函的 PDF 记录排版数据并比较")
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--pdf-dir", type=Path, required=True)
    parser.add_argument("--db", type=Path, required=True)
    parser.add_argument("--engine", choices=ENGINES, required=True)
    parser.add_argument("--version", required=True, help="生成 PDF 的软件版本")
    parser.add_argument("--baseline", choices=ENGINES, default="word")
    parser.add_argument("--baseline-version")
    parser.add_argument("--report", type=Path, help="另存 JSON 到新文件")
    parser.add_argument("--id", help="只读取一个样本编号")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--smoke", action="store_true", help="仅托管环境用 LibreOffice 转换并回读一份样本")
    mode.add_argument("--lab", action="store_true", help="仅托管环境转换 100 份并独立复核离线草稿预览")
    parser.add_argument("--pdf-offset", type=int, default=0, help="实验批内起点偏移，必须是 100 的倍数")
    args = parser.parse_args()
    hosted = os.getenv("GITHUB_ACTIONS") == "true" and os.getenv("RUNNER_ENVIRONMENT") == "github-hosted"
    if (args.smoke or args.lab) and (not hosted or args.engine != "libreoffice"):
        parser.error("--smoke 和 --lab 仅供 GitHub 托管运行器使用 LibreOffice")
    if (args.pdf_offset and not args.lab) or (args.lab and args.id):
        parser.error("--pdf-offset 仅限 --lab，不能同时指定单份编号")
    require(args.version.strip(), "请填写真实引擎版本")
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    require(manifest["schema"] == samples.SCHEMA and manifest["synthetic"] is True, "仅接受排版实验室合成清单")
    requested = manifest["samples"]
    require(0 < len(requested) == manifest["count"] <= 1000 and len({r["id"] for r in requested}) == len(requested),
            "清单数量异常或编号重复")
    if args.lab:
        offset = args.pdf_offset
        require(len(requested) in (100, 1000) and offset >= 0 and offset % 100 == 0
                and offset+100 <= len(requested), "实验批次与 PDF 取样范围不符")
        requested = requested[offset:offset+100]
    if args.id:
        requested = [s for s in requested if s["id"] == args.id]
    if args.smoke:
        requested = requested[:1]
    require(requested, "未找到指定样本")
    if len(requested) > 1 and not hosted:
        parser.error("批量采集仅限 GitHub 托管运行器。本机请使用 --id 指定一份")
    args.db.parent.mkdir(parents=True, exist_ok=True)
    if args.lab:
        originals = samples.verify_originals(args.manifest.parent, manifest["samples"], args.pdf_offset)
        previews = render_lab(args, requested, originals)
    db = sqlite3.connect(args.db)
    rows = []
    try:
        db.executescript(SCHEMA)
        if not args.baseline_version and args.engine != args.baseline:
            versions = db.execute("SELECT DISTINCT version FROM measurements WHERE engine=?", (args.baseline,)).fetchall()
            require(len(versions) <= 1, "存在多个基准版本，请通过 --baseline-version 选择其一")
            if versions:
                args.baseline_version = versions[0][0]
        for sample in requested:
            try:
                rows.append(collect(db, args, sample))
            except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
                rows.append(dict(id=sample["id"], dataset=sample["dataset"], reason=str(error), comparison=None))
            if args.lab:
                rows[-1]["draftDiagnostic"] = draft_diagnostic(db, rows[-1], sample, previews[sample["id"]])
        if args.lab:
            product = product_report(db, args, requested, originals, previews)
    finally:
        db.close()
    measured = sum("measurement" in r for r in rows)
    compared = sum(r["comparison"] is not None for r in rows)
    report = dict(engine=args.engine, version=args.version, baseline=args.baseline,
                  baselineVersion=args.baseline_version, pymupdf=fitz.VersionBind,
                  requested=len(rows), measured=measured, matched=compared,
                  datasets={d: statistics(rows, d) for d in ("calibration", "holdout")}, samples=rows)
    if args.lab:
        report.update(product=product, structuralCount=manifest["count"], pdfOffset=args.pdf_offset,
                      draftDiagnostics={d: lab_statistics(rows, d) for d in ("calibration", "holdout")})
    output = json.dumps(report, ensure_ascii=False, indent=2)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        with args.report.open("x", encoding="utf-8") as stream:
            stream.write(output+"\n")
    print(output)
    if args.lab and (measured != len(requested) or not all(
            group["comparableDrafts"] and group["completeDrafts"] == report["datasets"][name]["requested"]
            for name, group in report["draftDiagnostics"].items())):
        raise SystemExit(1)
    if args.lab and not all(group["measured"] == group["unique"] and group["comparable"]
                            and not group["unstable"] for group in product["datasets"].values()):
        raise SystemExit(1)
    if not measured or (args.smoke and not rows[0]["measurement"]["matchedBodyChars"]):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
