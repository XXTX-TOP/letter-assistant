"""Collect text-layer evidence from controlled, synthetic layout PDFs."""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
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


def read_pdf(file, draft, v):
    # Keep the PDF's reading order and text-line boundaries. Record glyph origins in points.
    pages, lines, chars = [], [], []
    flags = fitz.TEXTFLAGS_RAWDICT & ~fitz.TEXT_PRESERVE_IMAGES
    with fitz.open(file) as pdf:
        require(pdf.is_pdf and not pdf.needs_pass and 0 < len(pdf) <= 500, "需要可读的合成 PDF")
        for page in pdf:
            n, line = page.number + 1, 0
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
    # Match exact text only. Remove spacing introduced by PDF export and the known page counter.
    indices = [i for i, c in enumerate(chars) if not c[-1].isspace() and c[-1] not in ("\u200b", "\ufeff", "\u00ad")]
    raw = "".join(chars[i][-1] for i in indices)
    require(len(raw) == len(indices), "PDF 存在多码元字形，无法可靠定位")
    skip = {i for m in re.finditer(r"第\d+页共\d+页", raw) for i in range(*m.span())}
    indices = [i for j, i in enumerate(indices) if j not in skip]
    text = "".join(chars[i][-1] for i in indices)
    require(all(anchor in text for anchor in ("工作联系函", "LAB-2026-04-007", draft["to"], draft["subject"])),
            "未找到合成标识、编号、主送和主题，需核对 PDF 来源及文字层")
    body = draft["body"].replace("\n", "")
    greeting = draft["to"]+"："
    start = text.find(greeting)
    start = start + len(greeting) if start >= 0 else -1
    after = draft["closing"]
    if draft["blocks"]:
        block = draft["blocks"][0]
        after = "专业：" if block["kind"] == "point" else block["caption"]
    aligned = start >= 0 and text.startswith(body+after, start)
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
    split = isolated = None
    notes = []
    if not aligned:
        notes.append("正文无法精确对齐，核对缺字、换行、页脚及文字层顺序，跳过位置比较")
    if missing:
        notes.append("复核缺失或提取顺序异常的尾部项目 " + ", ".join(missing))
    if all(sign[key] for key in ("issuer", "branch", "date")):
        split = len({p for key in ("issuer", "branch", "date") for p in sign[key][:2]}) > 1
        if split:
            notes.append("署名与日期跨页，检查落款段中不分页和剩余高度")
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
                   pageBoxes=[list(p[1:4]) for p in pages], bodyFonts={k: sorted(vals) for k, vals in fonts.items()},
                   signature=sign, signatureSplit=split, closingSeparated=isolated, missing=missing, notes=notes)
    return summary, pages, lines, rows


def save(db, sample, engine, version, pdf):
    sid = sample["id"]
    draft = samples.letter(sample["variables"])
    pdf_sha = sha256(pdf.read_bytes()).hexdigest()
    summary, pages, lines, chars = read_pdf(pdf, draft, sample["variables"])
    key = (sid, sample["sha256"], engine, version, pdf_sha)
    previous = db.execute("SELECT id FROM measurements WHERE sample=? AND doc_sha=? AND engine=? "
                          "AND version=? AND pdf_sha=?", key).fetchone()
    if previous:
        return previous[0], summary, pdf_sha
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


def compare(a, b, current, baseline, paragraphs):
    # No fuzzy alignment of repeated synthetic text. A missing character invalidates the comparison.
    if not a or len(a) != len(b) or sum(map(len, paragraphs)) != len(a):
        return None
    different = []
    for i, (left, right) in enumerate(zip(current["pageBoxes"], baseline["pageBoxes"]), 1):
        if left != right:
            different.append(i)
    if current["pages"] != baseline["pages"]:
        different.append(min(current["pages"], baseline["pages"])+1)
    for key, left in current["signature"].items():
        right = baseline["signature"][key]
        if left != right:
            different.extend(val[0] for val in (left, right) if val)
    x_errors = []
    for u, v in zip(a, b):
        if u[0] == v[0]:
            x_errors.append(abs(u[2]-v[2]))
        if (u[0] != v[0] or u[6].split("+")[-1] != v[6].split("+")[-1] or abs(u[7]-v[7]) > 0.01
                or abs(u[2]-v[2]) > 0.01 or abs(u[3]-v[3]) > 0.01):
            different.append(min(u[0], v[0]))

    def by_line(data):
        groups = {}
        for i, glyph in enumerate(data):
            groups.setdefault(glyph[:2], []).append(i)
        return {(ids[0], ids[-1]): page for (page, _), ids in groups.items()}

    la, lb = by_line(a), by_line(b)
    for start, _ in la.keys() ^ lb.keys():
        different.append(min(a[start][0], b[start][0]))
    common = [span for span, page in la.items() if lb.get(span) == page]
    y_errors = [abs(a[i][3]-b[i][3]) for i, _ in common]
    widths = [abs((a[j][5]-a[i][4])-(b[j][5]-b[i][4])) for i, j in common]
    ca, cb = Counter(la.values()), Counter(lb.values())
    page_lines = [dict(page=i, actual=ca[i], baseline=cb[i], delta=ca[i]-cb[i])
                  for i in range(1, 1+max(current["pages"], baseline["pages"]))]
    para_matches, pos, ends = 0, 0, set()
    for p in paragraphs:
        end = pos + len(p)-1
        para_matches += int((a[pos][0], a[end][0]) == (b[pos][0], b[end][0]))
        ends.add(end)
        pos = end+1
    wraps_a, wraps_b = {j for _, j in la}-ends, {j for _, j in lb}-ends
    return dict(firstDifferencePage=min(different) if different else None, pageCountEqual=current["pages"] == baseline["pages"],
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
        return [...document.querySelectorAll('#sheets .paper')].map(sheet => ({
          body:[...sheet.querySelectorAll('[data-offset]')].map(node => node.textContent).join(''),
          signature:[...sheet.querySelectorAll('.sigline')].map(node => node.textContent),
          closing:sheet.querySelector('[data-source="closing"]')?.textContent || '',
          footer:sheet.querySelector('.pagenum')?.textContent.replace(/\\s/g,'') || ''
        }));
      }, prepare(data).d);
      records.push({id,inputSha256,pages});
    }
    if (issues.length) throw Error('Browser preview error');
    process.stdout.write(JSON.stringify({browser:browser.version(),records}));
  } finally {await browser.close()}
})().catch(error => {console.error(error.message);process.exitCode=1});
"""


def render_lab(args, selected):
    # Only export fresh, checked inputs. A run converts exactly one 100-document window.
    folder = args.manifest.parent
    args.pdf_dir.mkdir(parents=True, exist_ok=True)
    require(not any(args.pdf_dir.iterdir()), "托管实验需要新的 PDF 目录")
    requests, files = [], []
    for row in selected:
        sid = row["id"]
        require(re.fullmatch(r"layout-[0-9]{5}", sid) and 1 <= int(sid[-5:]) <= 57000, "编号超出实验范围")
        require(row == samples.record(int(sid[-5:]), folder, None), "转换前合成样本复核失败")
        files.append(folder/row["file"])
        requests.append([sid, row["inputSha256"], samples.letter(row["variables"])])
    for i in range(0, len(files), 20):
        with TemporaryDirectory(prefix="layout-lab-") as profile:
            subprocess.run(["soffice", "-env:UserInstallation="+Path(profile).as_uri(), "--headless",
                            "--convert-to", "pdf", "--outdir", str(args.pdf_dir), *files[i:i+20]],
                           check=True, stdout=subprocess.DEVNULL, timeout=120)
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
    if not complete or not row.get("measurement", {}).get("matchedBodyChars"):
        return result
    measured = row["measurement"]
    actual = [[] for _ in range(measured["pages"])]
    for number, glyph in db.execute("SELECT page,glyph FROM characters WHERE measurement=? "
                                    "AND body_offset IS NOT NULL ORDER BY body_offset", (row["measurementId"],)):
        actual[number-1].append(glyph)
    actual = ["".join(letters) for letters in actual]
    first = next((i+1 for i in range(max(len(text), len(actual))) if text[i:i+1] != actual[i:i+1]), None)
    return dict(result, comparable=True, pageCountEqual=len(text) == len(actual), firstBodyDifferencePage=first,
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


def statistics(rows, dataset):
    subset = [row for row in rows if row["dataset"] == dataset]
    found = [row["measurement"] for row in subset if row.get("measurement")]
    pairs = [row["comparison"] for row in subset if row.get("comparison")]

    def ratio(num, den):
        return round(num/den, 6) if den else None

    def total(key):
        return sum(c[key] for c in pairs)

    def weighted(metric, weight):
        return ratio(sum((c[metric] or 0) * c[weight] for c in pairs), total(weight))

    return dict(requested=len(subset), measured=len(found), matched=len(pairs),
                comparisonCoverage=ratio(len(pairs), len(subset)),
                pageCountMatch=ratio(sum(p["pageCountEqual"] for p in pairs), len(pairs)),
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
    result["comparison"] = compare(body_rows(db, measurement), body_rows(db, ref), summary,
                                   json.loads(baseline), samples.paragraphs(sample["variables"]))
    if not result["comparison"]:
        result["reason"] = "至少一侧的合成正文无法精确对齐"
    elif digest == pdf_sha:
        result["advice"] = "两侧 PDF 摘要相同，请核对独立导出来源"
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
        previews = render_lab(args, requested)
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
    finally:
        db.close()
    measured = sum("measurement" in r for r in rows)
    compared = sum(r["comparison"] is not None for r in rows)
    report = dict(engine=args.engine, version=args.version, baseline=args.baseline,
                  baselineVersion=args.baseline_version, pymupdf=fitz.VersionBind,
                  requested=len(rows), measured=measured, matched=compared,
                  datasets={d: statistics(rows, d) for d in ("calibration", "holdout")}, samples=rows)
    if args.lab:
        report.update(structuralCount=manifest["count"], pdfOffset=args.pdf_offset,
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
    if not measured or (args.smoke and not rows[0]["measurement"]["matchedBodyChars"]):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
