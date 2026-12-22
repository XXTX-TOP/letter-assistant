"""Validate and summarize archived Mac input experiments without a new run."""
import json
import math
import sys
from pathlib import Path


def require(condition, label):
    if not condition:
        raise ValueError(label)


def percentile(rows, key, rank):
    values = sorted(row[key] for row in rows)
    require(all(type(t) in (int, float) and math.isfinite(t) and t >= 0 for t in values), key)
    return values[math.ceil(rank * len(values) / 100) - 1]


def groups(data):
    # Use the actual fixture order. Reject missing or mislabeled arms
    # before computing any cross-round percentiles.
    if "arrivals" in data:
        cases = [(2, False), (80, True), (2, True), (80, False)]
        return "isolate", data["arrivals"], cases, ("page", "extraFrame"), ("beforeToInput", "inputToDOM", "dispatchToFrame")
    samples = data["samples"]
    if "mode" in samples[0]:
        cases = [(2, "existing"), (2, "native"), (80, "native"), (80, "existing")]
        if "exercise" in data or len(samples) > 8:
            cases = [(2, "existing"), (2, "native"), (2, "bounded"),
                     (80, "bounded"), (80, "native"), (80, "existing")]
            require(data["captured"] == 8 * 23, "missing captured edits")
            if "photoCount" in data:
                images = data["photoCount"]
                require(images in (0, 4) and all(s["photos"] == images and
                        s["parts"] == (2799 if images else 2857) for s in samples), "fixture mismatch")
                require(data["burst"] == dict(edits=26, messages=2, receipts=2, fullMatches=2,
                          committedOnly=True, photos=images), "incorrect delayed receipt handling")
                packet = data["sparse"]
                require(type(packet["bytes"]) is int and 0 < packet["bytes"] < 512 and packet == dict(
                        bytes=packet["bytes"], units=3, gap=29600, refused=13, fields=2, oneRevision=True,
                        fullMatch=True, photos=images), "incorrect disjoint delivery")
                if images:
                    path = data["exportCheck"]["pathsSent"]
                    require(path == ["blob"], "expected a single export")
                    requests = data["exportCheck"]["photoRequests"]
                    require(isinstance(requests, list) and all(type(i) is int and 0 <= i < 4 for i in requests)
                            and len(set(requests)) == len(requests), "incorrect photo requests")
                    require(data["exportCheck"] == dict(paragraphs=2799, matchedImages=4, captions=4, pathsSent=path, photoRequests=requests),
                            "incomplete DOCX round trip")
            extra = data["exercise"]
            require(extra["revisionCount"] == extra["fullMatches"] == 6 and
                    extra["photos"] == 4 and extra["rejected"] >= 90 and
                    extra["undo"] == extra["redo"] == 2 and 0 < extra["maxBytes"] < 512 and
                    all(extra[k] is True for k in ("preeditCancelled", "markedSelection", "reopened")),
                    "partial native edit contract")
        return "textkit", samples, cases, ("page", "mode"), ("dispatchToInput", "dispatchToFrame")
    cases = [(v,) for v in ("early", "late", "contained", "noLimit", "noAssist", "noWrap",
                            "tenthBreaks", "softBreaks", "shortTail")]
    return "control", samples, cases, ("key",), ("beforeToInput", "dispatchToInput")


def validate(phase, item, keys):
    rows = item["rows"]
    require(len(rows) == 20, "partial trial")
    if phase != "control":
        require(item["fullMatch"] is True, "full layout")
    if phase == "textkit":
        require(item["simulatedCommit"] is True, "commit")
        if item["mode"] in ("native", "bounded"):
            require(item["isolatedUndo"] is True, "undo")
    stats_by_key = item["summary"]
    require(all(stats_by_key.get(key) for key in keys), "missing interval")
    for key, stats in stats_by_key.items():
        if stats is None:
            require(key in ("confirmToDOM", "confirmToFrame") and all(row[key] is None for row in rows), key)
            continue
        require(stats["n"] == len(rows), "sample count")
        for rank in (50, 95, 99):
            require(percentile(rows, key, rank) == stats[f"p{rank}"], f"{key} P{rank}")
    for row in rows:
        if phase == "control":
            actual = row["sendToBefore"] + row["beforeToInput"]
            total = row["dispatchToInput"]
        else:
            actual = row["dispatchToInput"] + row["inputToFrame"]
            total = row["dispatchToFrame"]
            if phase == "isolate":
                intervals = ("sendToBefore", "beforeHandlers", "beforeToInput", "inputToTarget",
                             "match", "handlers", "waitAndRender", "domToFrame")
                require(math.isclose(sum(row[name] for name in intervals), total, abs_tol=1e-5), "event order")
            require(0 <= row["inputToDOM"] <= row["inputToFrame"], "preview order")
        require(math.isclose(actual, total, abs_tol=1e-5), "timing mismatch")


def summary(data):
    data = data.get("report", data)
    require(data["hosted"] is True, "hosted samples required")
    phase, samples, order, fields, keys = groups(data)
    require([tuple(s[k] for k in fields) for s in samples] == order + order[::-1], "unexpected sample order")
    lines = [f"### {phase} · 托管 Mac 合成输入", "", "每行两轮各 20 次。单位为毫秒，最后一列合并同条件的 40 次取分位数。",
             "仅用于诊断。帧回调不代表物理屏幕已经更新，模拟确认不代表系统输入法。",
             "", "| 场景 | 指标 | 顺序 P95 | 倒序 P95 | P50 / P95 / P99 |",
             "| --- | --- | ---: | ---: | ---: |"]
    identity = {"isolate": ("paragraphs",), "control": ("length", "newlines", "offset", "innerWidth", "innerHeight"),
                "textkit": ("offset",)}
    for i, case in enumerate(order):
        left, right = samples[i], samples[-i-1]
        require(all(left[field] == right[field] for field in identity[phase]), "different fixtures")
        for item in (left, right):
            validate(phase, item, keys)
        if phase == "isolate":
            label = f"第 {case[0]} 页 " + ("额外等一帧" if case[1] else "连续")
        else:
            label = " / ".join(map(str, case))
        for key in keys:
            a, b = (t["summary"][key]["p95"] for t in (left, right))
            pool = left["rows"] + right["rows"]
            values = " / ".join(f"{percentile(pool, key, p):.3g}" for p in (50, 95, 99))
            lines.append(f"| {label} | {key} | {a:.3g} | {b:.3g} | {values} |")
    if phase == "textkit" and "exercise" in data:
        trial = data["exercise"]
        lines.extend(["", f'从原生文本存储读取 {data["captured"]} 次输入，选区、撤销和重做与全量预览相符 {trial["fullMatches"]}/6，'
                      f'四图重开通过，拒绝异常增量 {trial["rejected"]} 次，最大单条 {trial["maxBytes"]} 字节。'])
    if phase == "textkit" and "photoCount" in data:
        lines.append("延迟确认场景的 26 次录入合成两次传输。每次均核对全文、选区和重排结果，候选文字未进入文稿。")
        lines.append(f'两处编辑相距 29600 个 UTF-16 单元，同一条回执仅传改动的 3 个单元，含版本和位置共 {data["sparse"]["bytes"]} 字节。')
        lines.append("计时样稿包含四图。DOCX 回读正文 2799 段、按引用逐字节核对附图和图注 4/4。" if data["photoCount"]
                     else "计时样稿为 2857 段纯文字。四图仅在独立的改稿及恢复检查中使用。")
    return "\n".join(lines)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: python3 input-report.py FILE.json")
    print(summary(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))))
