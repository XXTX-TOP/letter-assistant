"""Validate a single VM's paired measurements or independently check two VMs."""
import argparse
import json
import math
import re
import sys
from decimal import Decimal
from pathlib import Path
from statistics import median

SIDES = ("base", "candidate")
MODES = ("plain", "composition")
PAGES = [1, 10, 50, 100]
RESOURCES = ("wallMs", "cpuMs", "peakRssBytes", "readBytes", "writeBytes", "threadsPeak")
META = ("schema", "role", "base", "candidate", "machine", "arch", "osVersion",
        "build", "cpus", "memoryBytes", "pages", "samples", "rounds", "burst", "order")


def require(ok, field):
    if not ok:
        raise ValueError(field)


def unique(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, f"重复字段 {key}")
        result[key] = value
    return result


def read(path):
    try:
        data = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)
    except (ValueError, OSError) as exc:
        raise ValueError(f"{path.name} 读取失败 {exc}") from exc
    require(isinstance(data, dict), path.name)
    return data


def positive_int(value):
    return type(value) is int and value > 0


def number(value):
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


def metadata(root, smoke):
    raw = read(root / "metadata.json")
    m = {k: raw[k] for k in META}
    require(positive_int(m["schema"]) and m["schema"] == 1, "metadata.schema")
    require(m["role"] in ("vm01", "vm02") and m["arch"] == "arm64", "role/arch")
    for key in ("machine", "osVersion", "build"):
        require(isinstance(m[key], str) and m[key].strip(), key)
    for key in SIDES:
        require(isinstance(m[key], str) and re.fullmatch("[a-f0-9]{40}", m[key]), key)
    require(smoke or m["base"] != m["candidate"], "对照提交相同")
    for key in ("cpus", "memoryBytes", "rounds", "samples"):
        require(positive_int(m[key]), key)
    pages = m["pages"]
    require(isinstance(pages, list) and pages and all(map(positive_int, pages))
            and len(set(pages)) == len(pages), "pages")
    require(type(m["burst"]) is int and m["burst"] >= 0, "burst")
    if not smoke:
        require(m["burst"] >= 20, "正式检查连续输入至少 20 次")
        require(pages == PAGES, "缺少标准页数或顺序不符")
        require(m["samples"] >= 20 and m["rounds"] >= 3, "正式检查至少 3 轮，每项 20 个样本")
    order = m["order"]
    require(isinstance(order, list) and len(order) == m["rounds"] * 2, "order 长度")
    start = list(SIDES if order[0] == "base" else SIDES[::-1])
    for i in range(m["rounds"]):
        require(order[2*i:2*i+2] == (start[::-1] if i % 2 else start), f"第 {i+1} 轮未交错")
    return m


def resources(path):
    data = read(path)
    for key in RESOURCES:
        value = data[key]
        if key in ("readBytes", "writeBytes"):
            ok = value is None or (type(value) is int and value >= 0)
        elif key in ("wallMs", "cpuMs"):
            ok = number(value) and value > 0
        else:
            ok = positive_int(value)
        require(ok, f"{path.name} {key}")
    return {k: data[k] for k in RESOURCES}


GATED = ("inputToDOM", "inputToFrame", "confirmToFrame")
MATCHES = ("fullMatch", "draftMatch", "caretMatch", "previewMatch")


def matches(case, name):
    for key in MATCHES:
        require(case.get(key) is True, f"{name} {key} 不一致")


def event_detail(raw, rows):
    """Supplementary only. No correction, rounding or replacement of a sample."""
    program = raw.get("programSHA256")
    reads, steps = raw.get("clockReads"), raw.get("clockStepsMs")
    require(isinstance(program, str) and re.fullmatch("[0-9a-f]{64}", program), "program")
    require(positive_int(reads) and reads <= 131072 and isinstance(steps, list)
            and len(steps) <= min(8, reads) and (reads == 131072 or len(steps) == 8)
            and all(number(x) and x > 0 for x in steps), "clock")
    previous = 0
    for sample in rows:
        stamps = sample.get("eventMs")
        require(isinstance(stamps, list) and len(stamps) == 5 and all(map(number, stamps)), "events")
        start, arrived, confirmed, dom, frame = stamps
        # WebKit may deliver the input on either side of compositionend.
        require(previous <= start <= min(arrived, confirmed) <= max(arrived, confirmed) <= dom <= frame,
                "sequence")
        previous = frame
        for key, elapsed in (("dispatchToInput", arrived-start), ("dispatchToFrame", frame-start),
                             ("inputToDOM", dom-arrived), ("inputToFrame", frame-arrived),
                             ("confirmToDOM", dom-confirmed), ("confirmToFrame", frame-confirmed)):
            require(math.isclose(elapsed, sample[key], abs_tol=1e-6), "elapsed")
    return dict(programSHA256=program, clockReads=reads, clockPositiveMs=steps,
                clockZeroReads=reads-len(steps), minObservedMs=min(steps, default=None))


def timing_detail(raw, rows):
    # Old receipts already contain the original durations. Do not invent
    # missing event timestamps or attest a program identity retrospectively.
    values = [r["inputToDOM"] for r in rows]
    rank = (len(values)*95 - 1)//100 + 1
    p95 = sorted(values)[rank-1]
    result = dict(inputToDOMMs=values, rank=rank, p95=p95, below=sum(v < p95 for v in values),
                  tied=values.count(p95), above=sum(v > p95 for v in values), zeros=values.count(0))
    try:
        result.update(event_detail(raw, rows))
    except (ValueError, OverflowError):
        result["programSHA256"] = None
    return result


def adjacent_repeats(order, traces):
    # Compare consecutive launches only, never a split of one sample set.
    pairs = []
    for i in range(1, len(order)):
        if order[i-1] != order[i]:
            continue
        side = order[i]
        first, second = (f"{side}-{j//2+1}" for j in (i-1, i))
        a, b = traces.get(first), traces.get(second)
        if not a or not b or not a["programSHA256"] or a["programSHA256"] != b["programSHA256"]:
            continue
        pairs.append(dict(first=first, second=second, firstP95=a["p95"], secondP95=b["p95"],
                          deltaMs=b["p95"]-a["p95"]))
    return pairs


def measurements(path, m, traces=None):
    data = read(path)
    require(positive_int(data.get("schema")) and data["schema"] == 1, f"{path.name} schema")
    clock = data.get("clockMinMs")
    require(clock is None or (number(clock) and clock > 0), f"{path.name} clockMinMs")
    pending = {(p, mode, pos) for p in m["pages"] for mode in MODES for pos in ("end", "middle")}
    result, shapes = {}, {}
    require(isinstance(data.get("cases"), list), f"{path.name} cases")
    for case in data["cases"]:
        page, mode, pos = case["pages"], case["mode"], case["position"]
        name = f"{path.name} {page} 页 {mode} {pos}"
        require(positive_int(page) and (page, mode, pos) in pending, name + " 重复或未知")
        pending.remove((page, mode, pos))
        matches(case, name)
        require(positive_int(case["paragraphs"]) and positive_int(case["editPage"])
                and case["editPage"] <= page, name + " 段落数或编辑页无效")
        require(positive_int(case["pagesAfter"]) and case["pagesAfter"] == page, name + " 编辑后页数")
        shapes[page, mode, pos] = (case["paragraphs"], case["editPage"])
        rows = case["samples"]
        require(isinstance(rows, list) and len(rows) == m["samples"], name + " 样本数不符")
        metrics = ["inputToDOM", "inputToFrame", "dispatchToInput", "dispatchToFrame"]
        if mode == "composition":
            metrics.extend(["confirmToDOM", "confirmToFrame"])
        for i, row in enumerate(rows, 1):
            require(isinstance(row, dict), f"{name} 样本 {i}")
            for key in metrics:
                require(number(row.get(key)), f"{name} 样本 {i} {key} 无效")
            require(row["inputToDOM"] <= row["inputToFrame"] <= row["dispatchToFrame"]
                    and row["dispatchToInput"] <= row["dispatchToFrame"], f"{name} 样本 {i} 时序")
            require(math.isclose(row["dispatchToInput"] + row["inputToFrame"],
                                 row["dispatchToFrame"], abs_tol=1e-6), f"{name} 样本 {i} 调度时序")
            if mode == "plain":
                require(row.get("confirmToFrame") is None and row.get("confirmToDOM") is None,
                        f"{name} 样本 {i} 多余的组词耗时")
            if mode == "composition":
                require(row["confirmToDOM"] <= row["confirmToFrame"] <= row["dispatchToFrame"], f"{name} 样本 {i} 确认时序")
                require(math.isclose(row["confirmToFrame"] - row["confirmToDOM"],
                                     row["inputToFrame"] - row["inputToDOM"], abs_tol=1e-6),
                        f"{name} 样本 {i} 组词帧时序")
            require(all(row.get(k, True) is True for k in MATCHES), f"{name} 样本 {i} 内容不符")
        if traces is not None and (page, mode, pos) == (50, "composition", "end"):
            traces[path.stem] = timing_detail(data, rows)
        for key in metrics:
            values = sorted(row[key] for row in rows)
            result[page, mode, pos, key] = {
                f"p{p}": values[(len(values)*p - 1)//100] for p in (50, 95, 99)}
    require(not pending, f"{path.name} 缺少 {sorted(pending)}")
    for page in m["pages"]:
        require(len({shape[0] for key, shape in shapes.items() if key[0] == page}) == 1,
                f"{path.name} {page} 页段落数不一致")
        for pos in ("end", "middle"):
            require(shapes[page, "plain", pos] == shapes[page, "composition", pos],
                    f"{path.name} {page} 页 {pos} 编辑页不一致")
    pending = set(m["pages"]) if m["burst"] else set()
    bursts = {}
    require(isinstance(data.get("bursts", []), list), f"{path.name} bursts")
    for row in data.get("bursts", []):
        page = row["pages"]
        name = f"{path.name} 连续输入 {page} 页"
        require(positive_int(page) and page in pending, name + " 重复或未知")
        pending.remove(page)
        matches(row, name)
        require(positive_int(row["count"]) and row["count"] == m["burst"], name + " 次数")
        require(positive_int(row["pagesAfter"]) and row["pagesAfter"] >= page, name + " 页数")
        require(number(row["inputToFrame"]) and number(row["dispatchToFrame"])
                and row["inputToFrame"] <= row["dispatchToFrame"] and row["dispatchToFrame"] > 0, name + " 时序")
        for metric in ("dispatchToInput", "inputToDOM"):
            if metric in row:
                require(number(row[metric]), name + " " + metric)
        bursts[page] = {k: row[k] for k in ("dispatchToFrame", "inputToFrame", "pagesAfter")}
    require(not pending, f"{path.name} 缺少连续输入 {sorted(pending)}")
    return result, shapes, bursts, clock


def change(base, candidate):
    return (candidate - base) / base if base else None


def analyze(root, smoke):
    m = metadata(root, smoke)
    series, usage, bursts, failures = {}, [], [], []
    shapes, clocks, traces = None, [], {}
    for n in range(1, m["rounds"] + 1):
        pair, costs, continuous = {}, {}, {}
        for side in SIDES:
            prefix = f"{side}-{n}"
            pair[side], layout, continuous[side], clock = measurements(root / (prefix + ".json"), m, traces)
            clocks.append(clock)
            if shapes is None:
                shapes = layout
            require(shapes == layout, f"{prefix} 对照稿段落数或编辑页不一致")
            costs[side] = resources(root / (prefix + ".resources.json"))
        usage.append(dict(round=n, **costs))
        for page, old in sorted(continuous["base"].items()):
            require(old["pagesAfter"] == continuous["candidate"][page]["pagesAfter"],
                    f"第 {n} 轮 {page} 页连续输入页数不一致")
            bursts.append(dict(round=n, pages=page, base=old, candidate=continuous["candidate"][page]))
        for key, old in pair["base"].items():
            new = pair["candidate"][key]
            series.setdefault(key, []).append(dict(round=n, base=old, candidate=new,
                p95Change=change(old["p95"], new["p95"])))
    results = []
    for (page, mode, pos, metric), rounds in sorted(series.items()):
        old, new = (median(r[s]["p95"] for r in rounds) for s in SIDES)
        gated = metric in GATED
        over = Decimal(str(new)) > Decimal(str(old)) * Decimal("1.15")
        label = f"{m['role']} {page} 页 {mode} {pos} {metric}"
        if gated and min(old, new) == 0:
            failures.append(label + " P95 为零，计时精度不足")
        elif gated and over:
            failures.append(label + " P95 增幅超过 15%")
        target = None
        if metric == "inputToFrame" and mode == "plain":
            target = 50 if page == 100 else 33
        elif metric == "confirmToFrame":
            target = 50
        paragraphs, edit = shapes[page, mode, pos]
        coarse = min(old, new) < max([0.1] + [v * 10 for v in clocks if v])
        results.append(dict(lowResolution=coarse, pages=page, mode=mode, position=pos, metric=metric, rounds=rounds,
                            paragraphs=paragraphs, editPage=edit, targetMs=target,
                            baseP95Median=old, candidateP95Median=new, gated=gated,
                            p95Change=change(old, new), overLimit=over))
    return dict(metadata=m, clockMinMs=clocks, matches={k: True for k in MATCHES}, metrics=results,
                timing50={f"{s}-{i//2+1}": traces.get(f"{s}-{i//2+1}")
                          for i, s in enumerate(m["order"])} if traces else {},
                adjacentAA=adjacent_repeats(m["order"], traces),
                bursts=bursts, resources=usage, failures=failures)


def verify(first, second):
    a, b = first["metadata"], second["metadata"]
    require((a["role"], b["role"]) == ("vm01", "vm02"), "双机应依次为 vm01、vm02")
    require(a["machine"].strip().casefold() != b["machine"].strip().casefold(), "机器重复")
    for key in ("base", "candidate", "arch", "osVersion", "build", "cpus", "memoryBytes",
                "pages", "samples", "rounds", "burst"):
        require(a[key] == b[key], f"双机 {key} 不一致")
    for x, y in zip(first["metrics"], second["metrics"]):
        require(x["paragraphs"] == y["paragraphs"] and x["editPage"] == y["editPage"],
                "双机稿件不一致")


def ms(value):
    if value == 0:
        return "0"
    return "<0.01" if value < .01 else f"{value:.2f}"


def direction(ratio):
    if ratio is None:
        return "无基准"
    if ratio == 0:
        return "持平"
    return ("增加 " if ratio > 0 else "减少 ") + ("<0.1%" if abs(ratio) < .001 else f"{abs(ratio):.1%}")


def table(title, header):
    return ["", "## " + title, "", "| " + " | ".join(header) + " |", "|" + "---|" * len(header)]


def row(*cells):
    return "| " + " | ".join("未采集" if c is None else str(c) for c in cells) + " |"


def markdown(summary):
    status = {"smoke": "调试记录，不作验收", "fail": "未通过", "pass": "通过"}[summary["status"]]
    lines = [f"# Mac 输入对照 · {status}", "",
             "按同机、同轮、同页数和位置配对。逐轮用最近秩算分位数，比较两版各轮 P95 的中位数。"
             "输入至 DOM、输入至下一帧回调、组词确认至下一帧回调任一项增加超过 15% 即阻断。"
             "判定使用原始值。其他耗时和资源仅供观察。双机各自判定，不合并样本。",
             "", "时间单位为毫秒。DOM 取预览更新，帧取随后首个 requestAnimationFrame 回调。"
             "不代表实体按键、系统输入法或屏幕显示延迟。20 个样本的 P99 就是最大值。"
             "† 表示 P95 小于 0.1 毫秒或不足观测时钟步长的 10 倍，百分比易波动。", ""]
    lines.extend("- " + reason for reason in summary["failures"])
    for vm in summary["machines"]:
        m = vm["metadata"]
        role = m["role"]
        lines += ["", f"## {role} · {m['machine']} · " + ("调试" if summary["smoke"] else "未通过" if vm["failures"] else "机内通过"), "",
                  f"基线 `{m['base']}` → 候选 `{m['candidate']}`", "",
                  f"macOS {m['osVersion']} ({m['build']}) ARM64，{m['cpus']} 核，"
                  f"{m['memoryBytes']/2**30:g} GiB。每项每轮 {m['samples']} 次，顺序为 "
                  + " → ".join(m["order"]) + "。全文、草稿、光标和预览均匹配。"]
        if None in vm["clockMinMs"]:
            lines.append("部分时钟步长未能测出。")
        lines += table(role + " 各轮 P95 中位数", ["场景", "指标", "基线", "候选", "变化", "判定", "观察目标"])
        details = table(role + " 分轮明细", ["场景", "指标", "轮", "基线 P50/95/99", "候选 P50/95/99", "P95 变化"])
        for item in vm["metrics"]:
            scene = (f"{item['pages']}页" + ("组词" if item["mode"] == "composition" else "普通")
                     + ("文末" if item["position"] == "end" else "文中") + f"（第{item['editPage']}页）")
            old, new, target = item["baseP95Median"], item["candidateP95Median"], item["targetMs"]
            verdict = "观察"
            if item["gated"]:
                verdict = "精度不足" if not min(old, new) else "超线" if item["overLimit"] else "线内"
            goal = "—" if not target else f"≤{target} " + ("达到" if new <= target else "未达到")
            lines.append(row(scene, item["metric"], ms(old), ms(new),
                             direction(item["p95Change"]) + (" †" if item["lowResolution"] else ""),
                             verdict, goal))
            for pair in item["rounds"]:
                values = ["/".join(ms(pair[s][k]) for k in ("p50", "p95", "p99")) for s in SIDES]
                details.append(row(scene, item["metric"], pair["round"], *values, direction(pair["p95Change"])))
        lines += table(role + " 全程资源", ["轮", "版本", "总时长", "CPU 时间", "峰值 RSS (MiB)", "读 (B)", "写 (B)", "峰值线程"])
        for pair in vm["resources"]:
            for side in SIDES:
                x = pair[side]
                lines.append(row(pair["round"], side, ms(x["wallMs"]), ms(x["cpuMs"]),
                                 f"{x['peakRssBytes']/2**20:.1f}", x["readBytes"], x["writeBytes"], x["threadsPeak"]))
        if vm["bursts"]:
            lines += table(f"{role} 连续输入 {m['burst']} 次", ["轮", "页数", "版本", "调度至帧", "输入至帧", "结束页数"])
            for pair in vm["bursts"]:
                for side in SIDES:
                    x = pair[side]
                    lines.append(row(pair["round"], pair["pages"], side, ms(x["dispatchToFrame"]),
                                     ms(x["inputToFrame"]), x["pagesAfter"]))
        if vm["timing50"]:
            lines += table(role + " 50 页文末组词 inputToDOM 诊断",
                           ["运行", "末测最小正步长", "同值次数/相邻读数", "P95 秩", "P95",
                            "低于/等于/高于", "零值", "原始耗时（采样顺序）"])
            for name, t in vm["timing50"].items():
                counts = (f"{t['clockZeroReads']}/{t['clockReads']}" if t["programSHA256"]
                          else "附加诊断缺失或无效")
                lines.append(row(name, t.get("minObservedMs"), counts,
                                 t["rank"], t["p95"], f"{t['below']}/{t['tied']}/{t['above']}",
                                 t["zeros"], ", ".join(map(str, t["inputToDOMMs"]))))
            lines += ["", "原始 JSON 的 eventMs 依次为调度、输入、组词确认、DOM、下一帧的页面相对时间。"
                      "末测使用同页时钟，未见正步长时精度未知。A/A 仅比较同一机内相邻两次启动、"
                      "同侧且探针、页面和脚本摘要一致的运行。差值含启动和调度波动，不扣除、不替代原判定。"]
            if not vm["adjacentAA"]:
                lines.append("没有可核对的相邻同程序记录。")
            for aa in vm["adjacentAA"]:
                lines.append(f"- A/A {aa['first']} → {aa['second']}，P95 {aa['firstP95']} → "
                             f"{aa['secondP95']} ms，差值 {aa['deltaMs']:+g} ms。")
        lines += details
    return "\n".join(lines) + "\n"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--verify", type=Path, metavar="VM02_DIR")
    parser.add_argument("--smoke", action="store_true")
    args = parser.parse_args(argv)
    summary = dict(schema=1, status="fail", smoke=args.smoke, machines=[], failures=[])
    roots = [args.directory] + ([args.verify] if args.verify else [])
    for root in roots:
        try:
            vm = analyze(root, args.smoke)
            summary["machines"].append(vm)
            summary["failures"].extend(vm["failures"])
        except (ValueError, KeyError, TypeError, OverflowError) as exc:
            summary["failures"].append(f"{root.name} 数据无效 {exc}")
    invalid = len(summary["machines"]) != len(roots)
    if len(summary["machines"]) == 2:
        try:
            verify(*summary["machines"])
        except ValueError as exc:
            summary["failures"].append(str(exc))
            invalid = True
    if args.smoke and not invalid:
        summary["status"] = "smoke"
    elif not summary["failures"]:
        summary["status"] = "pass"
    for reason in summary["failures"]:
        print(reason, file=sys.stderr)
    (args.directory / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    (args.directory / "report.md").write_text(markdown(summary), encoding="utf-8")
    print(summary["status"])
    return int(summary["status"] == "fail")


if __name__ == "__main__":
    sys.exit(main())
