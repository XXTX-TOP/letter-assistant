"""Summarize one analyze.py report. Exit 0 means summarized, never accepted.

python3 -B tests/layout/evidence.py results.json --json evidence.json --markdown evidence.md
Uses only the Python standard library. No source document, database or host is opened.
"""
import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import sys


GROUPS = {"calibration": "校准", "holdout": "留出"}
ENGINES = ("preview", "word", "wps", "libreoffice")
LIMIT = 64 * 1024 * 1024


def require(condition):
    if not condition:
        raise ValueError("报告结构或计数异常")


def parse(data):
    def unique(items):
        result = dict(items)
        require(len(result) == len(items))
        return result

    def finite(raw):
        value = float(raw)
        require(math.isfinite(value))
        return value

    require(len(data) <= LIMIT)
    return json.loads(data, object_pairs_hook=unique, parse_float=finite, parse_constant=finite)


def integer(value, low=0, high=1000):
    require(type(value) is int and low <= value <= high)
    return value


def digest(value):
    require(isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value))
    return value


def verify_counts(source, **counts):
    for key, count in counts.items():
        require(integer(source[key]) == count)


def measurement(row):
    m = row.get("measurement")
    if m is None:
        require("pdfSha256" not in row)
        return None
    digest(row["pdfSha256"])
    pages = integer(m["pages"], 1, 500)
    integer(m["matchedBodyChars"], 0, 10000)
    if "pageEvidence" in m:
        require(len(m["pageEvidence"]) == pages)
        for page in m["pageEvidence"]:
            if page["textSha256"] is not None:
                digest(page["textSha256"])
    return m


def uncertain(m):
    return ("pageEvidence" not in m or any(p["textSha256"] is None for p in m["pageEvidence"])
            or bool(m.get("missing")) or m.get("signatureSplit") is None or m.get("closingSeparated") is None)


def page_numbers(items, maximum):
    require(isinstance(items, list) and len(items) <= maximum)
    values = {integer(n, 1, maximum) for n in items}
    require(items == sorted(values))
    return values


def differences(m, pages, body):
    # Legacy reports can compare body positions but have no per-page text evidence.
    incomplete = not pages or not body or uncertain(m)
    actual, delta = m["pages"], integer((pages or body)["pageDelta"], -499, 499)
    base = integer(actual - delta, 1, 500)
    limit = max(actual, base)
    seen = set()
    if pages is not None:
        verify_counts(pages, currentPages=actual, baselinePages=base)
        require(pages["pageCountEqual"] is (delta == 0))
        require(pages["extraPages"] == list(range(base+1, actual+1)))
        require(pages["missingPages"] == list(range(actual+1, base+1)))
        shared = min(actual, base)
        unknown = page_numbers(pages["unverifiedPages"], shared)
        incomplete |= bool(unknown)
        seen.update(range(shared+1, limit+1))
        for key in ("textDifferences", "geometryDifferences", "textAvailabilityChanges"):
            seen.update(page_numbers(pages[key], shared))
        require(seen == page_numbers(pages["differentPages"], limit))
        require(pages["firstDifferencePage"] == min(seen, default=None))
    if body is not None:
        require(m["matchedBodyChars"] > 0 and body["pageCountEqual"] is (delta == 0))
        require(integer(body["pageDelta"], -499, 499) == delta)
        first = body["firstDifferencePage"]
        if first is not None:
            seen.add(integer(first, 1, limit))
        if pages is not None:
            all_pages = page_numbers(body["differentPages"], limit)
            require(seen <= all_pages and first == min(all_pages, default=None))
        elif delta:
            require(first is not None)
    return bool(seen), incomplete


def pdf_counts(data, rows):
    counts = dict(samples=len(rows), measured=0, missingPdf=0, missingBaseline=0, skipped=0,
                  duplicatePdf=0, compared=0, bodyCompared=0, different=0, undetermined=0)
    recording = data["engine"] == data["baseline"] and data.get("baselineVersion") in (None, data["version"])
    for row in rows:
        m = measurement(row)
        body, pages = row["comparison"], row.get("pageComparison")
        reference = row.get("baselinePdfSha256")
        if m is None:
            require(reference is None and body is None and pages is None and not row.get("duplicatePdf"))
            counts["missingPdf"] += 1
            continue
        counts["measured"] += 1
        digest(row["docxSha256"])
        if reference is None:
            require(body is None and pages is None and not row.get("duplicatePdf"))
            counts["skipped" if recording else "missingBaseline"] += 1
            continue
        require(not recording)
        if digest(reference) == row["pdfSha256"]:
            # Older analyze.py still supplied comparison metrics for identical PDFs.
            counts["duplicatePdf"] += 1
            continue
        require(not row.get("duplicatePdf"))
        if body is None and pages is None:
            counts["skipped"] += 1
            counts["undetermined"] += 1
            continue
        different, incomplete = differences(m, pages, body)
        counts["compared"] += 1
        counts["bodyCompared"] += int(body is not None)
        counts["different"] += int(different)
        counts["undetermined"] += int(incomplete)
    return counts


def product_counts(originals):
    counts = dict(inputs=len(originals), repeatedInputs=sum(len(r["variants"])-1 for r in originals),
                  measured=0, missingPdf=0, skipped=0, compared=0, bodyCompared=0, different=0, undetermined=0)
    for row in originals:
        m, preview = measurement(row), row["preview"]
        require(type(preview["comparable"]) is bool)
        if m is None:
            require(not preview["comparable"])
            counts["missingPdf"] += 1
            continue
        counts["measured"] += 1
        if preview.get("complete") is not True or row.get("stablePreview") is not True:
            require(not preview["comparable"])
            counts["skipped"] += 1
            counts["undetermined"] += 1
            continue
        require(preview["inputSha256"] == row["inputSha256"])
        draft = integer(preview["draftPages"], 1, 10000)
        if "pageCountEqual" in preview:
            require(preview["pageCountEqual"] is (draft == m["pages"]))
        counts["compared"] += 1
        if not preview["comparable"]:
            # The draft is complete but body alignment failed. Preserve the actual page count difference.
            counts["different"] += int(draft != m["pages"])
            counts["undetermined"] += 1
            continue
        require(m["matchedBodyChars"] > 0)
        lines, tail = row["lines"], row["tail"]["samePages"]
        a, b = lines["previewEndsByPage"], lines["pdfEndsByPage"]
        require(len(a) == draft and len(b) == m["pages"])
        ends_by_source = []
        for sheets in (a, b):
            require(isinstance(sheets, list) and all(isinstance(sheet, list) for sheet in sheets))
            ends = [integer(pos, 1, m["matchedBodyChars"]) for sheet in sheets for pos in sheet]
            require(ends and ends[-1] == m["matchedBodyChars"] and ends == sorted(set(ends)))
            ends_by_source.append(ends)
        require(lines["sameBreaks"] is (ends_by_source[0] == ends_by_source[1]))
        require(lines["sameCount"] is (len(ends_by_source[0]) == len(ends_by_source[1])))
        if "sameLinesByPage" in lines:
            require(lines["sameLinesByPage"] is (a == b))
        first = preview["firstBodyDifferencePage"]
        if first is not None:
            integer(first, 1, max(len(a), len(b)))
        if "differentBodyPages" in preview:
            require(first == min(page_numbers(preview["differentBodyPages"], max(len(a), len(b))), default=None))
        ends = [tail[key] for key in ("closing", "attachment", "issuer", "branch", "date")]
        require(all(value is None or type(value) is bool for value in ends))
        different = a != b or first is not None or False in ends or preview["datePageEqual"] is False
        incomplete = uncertain(m) or None in ends or preview["datePageEqual"] is None
        counts["bodyCompared"] += 1
        counts["different"] += int(different)
        counts["undetermined"] += int(incomplete)
    return counts


def summarize(data):
    # Accept only the two analyzer envelopes, never a claimed verdict or imported totals alone.
    basic = {"engine", "version", "baseline", "baselineVersion", "pymupdf", "requested", "measured",
             "matched", "datasets", "samples"}
    laboratory = {"structuralCount", "pdfOffset", "draftDiagnostics", "product"}
    require(isinstance(data, dict) and set(data) in (basic, basic | laboratory))
    require(data["engine"] in ENGINES and data["baseline"] in ENGINES)
    rows = data["samples"]
    require(isinstance(rows, list) and 0 < len(rows) <= 1000)
    index = {}
    for row in rows:
        sid = row["id"]
        require(re.fullmatch("layout-[0-9]{5}", sid) and 1 <= int(sid[-5:]) <= 57000)
        require(sid not in index and row["dataset"] in GROUPS)
        index[sid] = row
    require(set(data["datasets"]) == set(GROUPS))
    summary = dict(schema="layout-evidence-v1", scope="synthetic", samples=len(rows),
                   realHosts={"word": "unverified", "wps": "unverified"}, pdf={}, product=None)
    for key in GROUPS:
        selected = [r for r in rows if r["dataset"] == key]
        counts = pdf_counts(data, selected)
        summary["pdf"][key] = counts
        verify_counts(data["datasets"][key], requested=len(selected), measured=counts["measured"],
                      matched=sum(r["comparison"] is not None for r in selected))
    verify_counts(data, requested=len(rows), measured=sum(c["measured"] for c in summary["pdf"].values()),
                  matched=sum(r["comparison"] is not None for r in rows))
    if "product" not in data:
        return summary

    product = data["product"]
    require(product["scope"] == "unchanged-export-vs-same-draft")
    originals = product["originals"]
    require(isinstance(originals, list) and 0 < len(originals) <= len(rows))
    assigned, inputs = set(), set()
    for row in originals:
        variants = row["variants"]
        require(isinstance(variants, list) and 0 < len(variants) <= len(rows) and variants[0] == row["id"])
        hashed = digest(row["inputSha256"])
        require(hashed not in inputs)
        inputs.add(hashed)
        for sid in variants:
            require(sid in index and sid not in assigned and index[sid]["dataset"] == row["dataset"])
            require(index[sid]["draftDiagnostic"]["inputSha256"] == hashed)
            assigned.add(sid)
    require(assigned == set(index))
    summary["product"] = {}
    for key in GROUPS:
        selected = [r for r in originals if r["dataset"] == key]
        counts = product_counts(selected)
        verify_counts(product["datasets"][key], selected=summary["pdf"][key]["samples"],
                      unique=len(selected), measured=counts["measured"], comparable=counts["bodyCompared"])
        summary["product"][key] = counts
    return summary


FACES = ("仿宋", "仿宋_GB2312", "宋体", "黑体", "楷体", "Times New Roman", "Arial")


def environment_key(text):
    """Read only the renderer versions and all seven fontconfig mappings from the lab manifest."""
    lines = text.splitlines()
    require(len(lines) >= 19 and re.fullmatch("[0-9a-f]{40}", lines[0]))
    require(lines[3].startswith("Google Chrome ") and lines[4].startswith("LibreOffice "))
    features = [line.rstrip() for line in lines[1:5]]
    pairs = lines[-2*len(FACES):]
    for name, entry, checksum in zip(FACES, pairs[::2], pairs[1::2]):
        prefix = name+" -> "
        require(entry.startswith(prefix) and entry[len(prefix):].strip())
        features.extend((entry, digest(checksum)))
    return sha256(json.dumps(features, ensure_ascii=False).encode("utf-8")).hexdigest()


def environment_for(report):
    path = report.with_name("environment.txt")
    require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= 65536)
    return environment_key(path.read_text(encoding="utf-8"))


def compare(previous, current, *, previous_environment=None, current_environment=None):
    """Compare measurements, not timestamps in ZIP/PDF containers. Never echo a sample ID."""
    if previous_environment is None or digest(previous_environment) != digest(current_environment):
        raise ValueError("缺字体映射或环境不同，不作跨次对比")
    summary = summarize(current)
    summary["environmentSha256"] = current_environment
    for report, checked in ((previous, summarize(previous)), (current, summary)):
        require(checked["product"] is not None and report["measured"] == report["requested"])
        require(all(not fields["missingPdf"] and not fields["skipped"] for fields in checked["product"].values()))
    for key in ("engine", "version", "baseline", "baselineVersion", "pymupdf",
                "structuralCount", "pdfOffset"):
        require(previous[key] == current[key])
    old = {row["id"]: row for row in previous["samples"]}
    require(set(old) == {row["id"] for row in current["samples"]})
    variants = 0
    for row in current["samples"]:
        ref = old[row["id"]]
        require(ref["dataset"] == row["dataset"] and digest(ref["docxSha256"]) == digest(row["docxSha256"]))
        variants += int(ref["measurement"] != row["measurement"])
    source = {row["inputSha256"]: row for row in previous["product"]["originals"]}
    originals = current["product"]["originals"]
    require(set(source) == {row["inputSha256"] for row in originals})
    fields = ("stablePreview", "preview", "measurement", "lines", "tail")
    changed = parts = comparable = mismatches = 0
    for row in originals:
        ref = source[row["inputSha256"]]
        require(ref["dataset"] == row["dataset"] and sorted(ref["variants"]) == sorted(row["variants"]))
        parts += int(digest(ref["partsSha256"]) != digest(row["partsSha256"]))
        changed += int(any(ref.get(k) != row.get(k) for k in fields))
        if row["preview"]["comparable"]:
            comparable += 1
            mismatches += int(row["preview"]["draftPages"] != row["measurement"]["pages"])
    summary["delta"] = dict(variants=len(old), changedMeasurements=variants, originals=len(source),
                            changedOriginalParts=parts, changedOriginalLayout=changed,
                            comparable=comparable, pageMismatches=mismatches)
    return summary


def read_report(path):
    require(path.is_file() and not path.is_symlink())
    with path.open("rb") as stream:
        return parse(stream.read(LIMIT+1))


def markdown(summary):
    lines = ["# 合成文书版式证据", "", f"选取 {summary['samples']} 份样本。真实 Word 与 WPS 均待核。",
             "", "## 同一 DOCX 的 PDF 对照", "",
             "|数据集|样本|缺 PDF|缺基准|重复 PDF|跳过|已对照|可比正文|有差异|待核|",
             "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for key, label in GROUPS.items():
        c = summary["pdf"][key]
        lines.append(f"|{label}|{c['samples']}|{c['missingPdf']}|{c['missingBaseline']}|{c['duplicatePdf']}|"
                     f"{c['skipped']}|{c['compared']}|{c['bodyCompared']}|{c['different']}|{c['undetermined']}|")
    lines.extend(["", "## 原始导出与产品预览", ""])
    if summary["product"] is None:
        lines.append("本次未提供同源预览对照。")
    else:
        lines.extend(["|数据集|不同输入|合并重复输入|缺 PDF|跳过|已对照|可比正文|有差异|待核|",
                      "|---|---:|---:|---:|---:|---:|---:|---:|---:|"])
        for key, label in GROUPS.items():
            c = summary["product"][key]
            lines.append(f"|{label}|{c['inputs']}|{c['repeatedInputs']}|{c['missingPdf']}|{c['skipped']}|"
                         f"{c['compared']}|{c['bodyCompared']}|{c['different']}|{c['undetermined']}|")
    if "delta" in summary:
        d = summary["delta"]
        lines.extend(["", "## 与上次实验对照", "",
                      f"变项测量变化 {d['changedMeasurements']}/{d['variants']}，"
                      f"原件内容变化 {d['changedOriginalParts']}/{d['originals']}，"
                      f"原件版式记录变化 {d['changedOriginalLayout']}/{d['originals']}。",
                      f"本次有 {d['comparable']} 份正文可比，其中 {d['pageMismatches']} 份预览和 PDF 页数不同。"
                      "两次结果相同仍须复核已有偏差。"])
    lines.extend(["", "有差异与待核可同时出现。缺件、重复 PDF 和仅采集基准的记录不计入已对照。",
                  "统计只覆盖报告内的合成样本，无法确认导出来源、图像内容或真实宿主版式。", ""])
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="读取单份版式报告，输出不含原文或样本标识的统计。")
    parser.add_argument("report", type=Path)
    parser.add_argument("--previous", type=Path, help="上次同批版式实验的 results.json")
    parser.add_argument("--json", type=Path, help="另存到新文件，省略时输出到标准输出")
    parser.add_argument("--markdown", type=Path, help="另存简明表格到新文件")
    args = parser.parse_args()
    try:
        data = read_report(args.report)
        if args.previous:
            require(not args.previous.samefile(args.report))
            summary = compare(read_report(args.previous), data,
                              previous_environment=environment_for(args.previous),
                              current_environment=environment_for(args.report))
        else:
            summary = summarize(data)
        output = json.dumps(summary, allow_nan=False, indent=2)+"\n"
        targets = [path for path in (args.json, args.markdown) if path]
        require(len(set(targets)) == len(targets) and all(not p.exists() and not p.is_symlink() for p in targets))
        if args.json:
            with args.json.open("x", encoding="utf-8") as stream:
                stream.write(output)
        if args.markdown:
            with args.markdown.open("x", encoding="utf-8") as stream:
                stream.write(markdown(summary))
        if not args.json:
            print(output, end="")
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError, OverflowError):
        print("汇总失败，请核对报告结构、样本范围、引擎版本、字体映射与新文件目标。", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
