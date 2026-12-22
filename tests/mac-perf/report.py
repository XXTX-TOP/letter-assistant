"""Compare matched runs. Only anonymized counters and timing samples are used."""
import json
import sys
from pathlib import Path
from statistics import median

base = Path(sys.argv[1])
reference = (base / "base.sha").read_text().strip()
candidate = (base / "new.sha").read_text().strip()
versions = {
    "27e1c843d6395c465feeedfa597ae288152ba3bf": "1.6.16",
    "18f90db3e30306ce063c87ff4f42ce20dd692e13": "1.6.14",
    "432b7d08d41613c1581234a7003ffc9598dea0a5": "1.6.15",
}
version = versions[reference]
print(f"固定基线 {version} · `{reference}` → `{candidate}`")
groups = [[json.loads((base / f"{side}-{n}.json").read_text()) for n in (1, 2, 3)] for side in ("base", "new")]
arch = (base / "arch.txt").read_text().strip()
assert arch == "arm64" or (version == "1.6.16" and arch == "x86_64")
print("### GitHub Apple Silicon · WKWebView" if arch == "arm64" else "### GitHub Intel 兼容性 · WKWebView")
print("使用相同虚构样本交替测量，各列取三轮中位数。帧回调不等于实际屏幕显示。")
print("| 场景 | 指标 | 原版 | 候选 | 变化 |")
print("| --- | --- | ---: | ---: | ---: |")
for scene in ("shortLetter", "photoLetter", "tenPages", "longLetter", "longPhotos"):
    pairs = [[record["scenes"][scene] for record in group] for group in groups]
    assert len({x["pages"] for group in pairs for x in group}) == 1, "page count changed"
    for row in pairs[1]:
        assert row["formats"] == 1 and row["blockFormats"] == 0, scene
    for row in pairs[0] + pairs[1]:
        assert row["fullMatch"]
        assert row["inputToFrame"]["n"] == 24 and row["compositionToFrame"]["n"] == 20
    for key, measure in (("batchPerEdit", "mean"), ("handler", "p95"), ("inputToFrame", "p95"),
                         ("compositionToFrame", "p95"), ("render", "p95"), ("formats", None),
                         ("blockFormats", None), ("fullMs", None)):
        a, b = (median(r[key][measure] if measure else r[key] for r in group) for group in pairs)
        delta = f"{b/a-1:+.1%}" if a else "—"
        print(f"| {scene} {pairs[1][0]['pages']} 页 | {key} {measure or ''} | {a:.3f} | {b:.3f} | {delta} |")
print("时间单位为毫秒。formats 与 blockFormats 是一次编辑触发的格式化次数。")

for label, records in zip(("baseline", "candidate"), groups):
    times = [r["scenes"]["longLetter"]["hotspots"] for r in records]
    print(label, "100 页各函数 30 次总耗时 ms（含子调用，不能叠加）",
          {k: median(row.get(k, {}).get("ms", 0) for row in times) for k in sorted(set().union(*times))})
    for key in ("probeHostMaxRssBytes", "hostCpuUserMs", "hostCpuSystemMs", "bridgeMessages", "desktopBridgeJsonBytes"):
        print(label, key, median(row[key] for row in records))


def phases(mode):
    always = ("dispatchToInput", "inputToDOM", "domToFrame", "inputToFrame", "dispatchToFrame")
    return always + ("confirmToDOM", "confirmToFrame") if mode == "commit" else always


def actions(size):
    return ("plain", "commit", "page80", "page2") if size == 100 else ("plain", "commit")


scenarios = [(f"editing{pages}p", pages, f"{pages} 页") for pages in (1, 4, 10, 100)]
scenarios += [("editingPhoto100p", 100, "四图 100 页"), ("notice6", 1, "公告 1 页"), ("notice250", 10, "公告 10 页")]

scenarios += [("styled10p", 10, "加粗标红 10 页"), ("styled100p", 100, "加粗标红 100 页")]

for side in ("base", "new"):
    for n in (1, 2, 3):
        r = json.loads((base / f"appkit-{side}-{n}.json").read_text())
        assert r["hosted"] and r["physicalDisplay"] is None and r["systemIME"] is None
        for key_name, size, label in scenarios:
            scenario = r["appkit"][key_name]
            assert scenario["fullMatch"] and scenario["pages"] == size
            assert scenario["composition"] == {"start": 22, "end": 22}
            if key_name.startswith("styled"):
                assert scenario["styled"]
            if size == 4 or key_name == "editingPhoto100p":
                assert scenario["captions"] == 4
            for mode in actions(size):
                if mode.startswith("page"):
                    assert scenario[mode]["fullMatch"]
                for key in phases(mode):
                    sample = scenario[mode][key]
                    assert sample["n"] == 20 and 0 <= sample["p50"] <= sample["p95"] <= sample["p99"]
            row = groups[0 if side == "base" else 1][n - 1]
            row[key_name] = scenario

print()
print("### AppKit 固定输入与标记文字")
print("在独立 WebKit 窗口测量。每次输入均核对文本，最后比较全文、分页与页脚。未接入实体键盘、系统输入法或屏幕采样。")
print("domToFrame 按每次已观察到正确文字的时刻，计算到下一帧回调的间隔。该数值不代表屏幕刷新。")
print("| 样本 | 操作 | 阶段 | 原版 P50 / P95 / P99 | 候选 P50 / P95 / P99 | P95 变化 |")
print("|---|---|---|---:|---:|---:|")
for key_name, size, label in scenarios:
    pairs = [[r[key_name] for r in group] for group in groups]
    assert len({(row["pages"], row["paragraphs"], row["letters"]) for pair in pairs for row in pair}) == 1
    for mode in actions(size):
        for phase in phases(mode):
            def percentiles(pair):
                return [median(r[mode][phase][q] for r in pair) for q in ("p50", "p95", "p99")]
            old, new = map(percentiles, pairs)
            def cell(vals):
                return " / ".join(f"{x:.1f}" for x in vals)
            diff = f"{new[1] / old[1] - 1:+.1%}" if old[1] else "—"
            print(f"| {label} | {mode} | {phase} | {cell(old)} | {cell(new)} | {diff} |")


print()
old_marks, new_marks = [[r["styled100p"]["getters"]["markRows"] for r in group] for group in groups]
if version == "1.6.14":
    assert all(n > 0 for n in old_marks) and new_marks == [0, 0, 0]
else:
    # Both 1.6.15 and its successors must avoid unneeded row projections.
    assert old_marks == new_marks == [0, 0, 0]
print(f"- 100 页含标红和加粗。独立追加 8 次输入，按段生成的格式列表数由 {old_marks} 变为 {new_marks}。")
print("\n### 百页有标红正文的属性读取\n")
print("在单独的 8 次末尾输入中计数，计数探针不进入计时循环。")
print("| 属性 | 基线三轮 | 候选三轮 |")
print("| --- | --- | --- |")
for key in ("value", "selectionStart", "selectionEnd"):
    old_reads, new_reads = [[r["styled100p"]["getters"][key]["calls"] for r in group] for group in groups]
    print(f"| {key} | {old_reads} | {new_reads} |")
    if version == "1.6.16":
        # Both sides already include the eight-input projection optimisation.
        assert all(b <= a for a, b in zip(old_reads, new_reads)), (key, old_reads, new_reads)
    elif key == "selectionEnd" or (key == "value" and version == "1.6.15"):
        assert all(a - b >= 8 for a, b in zip(old_reads, new_reads)), (key, old_reads, new_reads)
for key in ("notice6", "notice250"):
    counts = [[r[key]["statusWrites"] for r in group] for group in groups]
    print(f"- {key} 连续输入的暂存状态写入次数，原版 {counts[0]}，候选 {counts[1]}。")
print()
print("### 在正文中增删，交替 24 次")
print("原位增删后核对完整重排。分页含位置更新与写入页面，子项计时有重叠。")
print("| 页 | 阶段 | 原版均值 ms | 候选均值 ms | 原版 P95 ms | 候选 P95 ms |")
print("|---|---|---:|---:|---:|---:|")
probes = [json.loads((base / name).read_text()) for name in ("profile-base.json", "profile.json")]
assert all(p["hosted"] and p["fullMatch"] for p in probes)
assert probes[0]["pages"] == probes[1]["pages"]
old_traffic, new_traffic = [p["offsetTraffic"] for p in probes]
assert new_traffic["getAttributeCalls"] == 0 and new_traffic["expected"] > 0
assert new_traffic["writes"] == new_traffic["retained"] == new_traffic["expected"] == old_traffic["expected"]
for page in ("2", "80"):
    for k in ("field", "pager", "moveMarkup", "sheets", "caret"):
        old, new = [p["interior"][page][k] for p in probes]
        assert old["n"] == new["n"] == 24
        print(f'| {page} | {k} | {old["mean"]} | {new["mean"]} | {old["p95"]} | {new["p95"]} |')


print(f'第 2 页首段插字后须更新 {new_traffic["expected"]} 个光标位置。'
      f'候选保留并更新了 {new_traffic["retained"]} 个原节点。'
      f'显式 getAttribute 调用从 {old_traffic["getAttributeCalls"]} 次变为 {new_traffic["getAttributeCalls"]} 次。'
      '调用计数不含旧版通过 dataset 的读取。')


print("\n### 已加载编辑器中的短函切换\n")
print("两份合成草稿交替恢复，逐次核对当前内容。每组预热 4 次，记录 24 次。计时不含磁盘或云端读取。")
print("| 段落数 | 写入测量区次数 | 同步 P95 (ms) | 首帧回调 P95 (ms) | 后续帧回调 P95 (ms) |")
print("| ---: | ---: | ---: | ---: | ---: |")
for size in ("0", "6", "23", "24"):
    pair = [p["restore"][size] for p in probes]
    assert all(s["fullMatch"] and s["writes"] > 0 for s in pair)
    if int(size) < 24:
        assert pair[1]["writes"] == 1
    cols = [f'{pair[0]["writes"]} → {pair[1]["writes"]}']
    for phase in ("sync", "first", "next"):
        assert all(s[phase]["n"] == 24 for s in pair)
        cols.append(" → ".join(str(s[phase]["p95"]) for s in pair))
    print(f"| {size} | " + " | ".join(cols) + " |")


print("\n### 公告正文单字修改\n")
print("在控件自身布局完成后计时。单次格式和节点计数在计时外采集。")
print("| 段数 | 文本格式化 | 计页 | 替换的正文节点 | 被替换的标识 | 编辑和同步排版 P95 (ms) |")
print("| ---: | ---: | ---: | ---: | ---: | ---: |")
for length in ("6", "250", "2500"):
    pair = [p["notices"][length] for p in probes]
    assert all(s["fullMatch"] and s["editor"]["n"] == 24 for s in pair)
    assert pair[0]["pages"] == pair[1]["pages"]
    assert pair[1]["writes"] == dict(formats=1, recounts=1, lostRows=0, lostLogos=0), pair[1]
    cols = [" → ".join(str(s["writes"][k]) for s in pair) for k in ("formats", "recounts", "lostRows", "lostLogos")]
    cols.append(" → ".join(str(s["editor"]["p95"]) for s in pair))
    print(f"| {length} | " + " | ".join(cols) + " |")


logos = [p["notices"]["custom"] for p in probes]
assert all(s["fullMatch"] and s["editor"]["n"] == 24 for s in logos)
assert logos[0]["pages"] == logos[1]["pages"] > 1
assert logos[0]["cache"]["logoChars"] == logos[1]["cache"]["logoChars"] > 0
if version == "1.6.16":
    assert logos[0]["cache"]["embedded"] == 0 and logos[0]["cache"]["prefixes"] == 1
else:
    assert logos[0]["cache"]["embedded"] == logos[0]["pages"]
assert logos[1]["cache"]["embedded"] == 0 and logos[1]["cache"]["prefixes"] == 1
assert logos[1]["writes"] == dict(formats=1, recounts=1, lostRows=0, lostLogos=0)
print("\n### 双自定义页眉公告\n")
print("以 250 段文本和两张固定种子的合成 PNG 核对所有页面。只统计比较内容的字符数，不等于进程或显存占用。")
print("| 版本 | 页数 | 两图字符 | 单页缓存含图的页数 | 共用表头数 | 比较内容合计字符 | 同步排版 P95 (ms) |")
print("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
for name, sample in zip(("原版", "候选"), logos):
    info = sample["cache"]
    total = info["bodyChars"] + info["headerChars"]
    print(f"| {name} | {sample['pages']} | {info['logoChars']} | {info['embedded']} | "
          f"{info['prefixes']} | {total} | {sample['editor']['p95']} |")


print("\n### 双图公告第一段插入与删除\n")
print("记录首次插字的格式化次数和页面替换。插字和删除各预热 4 次，再分别取 24 次的 P95。")
print("| 版本 | 格式化次数 | 替换正文节点 | 替换标识 | 插字 P95 (ms) | 删除 P95 (ms) |")
print("| --- | ---: | ---: | ---: | ---: | ---: |")
for name, sample in zip(("原版", "候选"), logos):
    item = sample["firstEdit"]
    counts = item["counts"]
    assert item["fullMatch"] and item["insert"]["n"] == item["remove"]["n"] == 24
    for op in ("insert", "remove"):
        timing = item[op]
        assert 0 <= timing["p50"] <= timing["p95"] <= timing["p99"]
    print(f"| {name} | {counts['formats']} | {counts['lostRows']} | {counts['lostLogos']} | "
          f"{item['insert']['p95']} | {item['remove']['p95']} |")
assert logos[1]["firstEdit"]["counts"] == dict(formats=1, lostRows=0, lostLogos=0)


def comparison(scene, pages, operation, phase, paired):
    # Compare adjacent base/candidate rounds on the same VM. Report both
    # individual changes and the difference of medians. They can disagree.
    before, after = paired
    assert len(before) == len(after) == 3
    for a, b in zip(before, after):
        assert a["n"] == b["n"] > 0
        for sample in (a, b):
            assert 0 <= sample["p50"] <= sample["p95"] <= sample["p99"]

    def distribution(samples):
        return {k: round(median(row[k] for row in samples), 3) for k in ("p50", "p95", "p99")}

    old, new = map(distribution, paired)
    per_round = [round(b["p95"] - a["p95"], 3) for a, b in zip(before, after)]
    delta = round(new["p95"] - old["p95"], 3)
    direction = ("faster" if max(per_round) < 0 else "slower" if min(per_round) > 0
                 else "unchanged" if not any(per_round) else "mixed")
    return dict(scenario=scene, pages=pages, operation=operation, phase=phase,
                old=old, new=new, deltaP95=delta, deltaPercent=round(delta * 100 / old["p95"], 2) if old["p95"] else None,
                pairedDeltaP95=per_round, direction=direction, samplesPerRound=[s["n"] for s in before])


# Keep both directions. An earlier preview can mask a slower editor if we
# only retain the input-to-frame interval, or only retain improvements.
changes = []
for key_name, size, label in scenarios:
    for mode in actions(size):
        for phase in phases(mode):
            changes.append(comparison(key_name, size, mode, phase,
                                      [[r[key_name][mode][phase] for r in group] for group in groups]))
for scene in ("shortLetter", "photoLetter", "tenPages", "longLetter", "longPhotos"):
    for phase in ("handler", "render", "inputToFrame", "compositionToFrame"):
        changes.append(comparison(scene, groups[1][0]["scenes"][scene]["pages"], "script", phase,
                                  [[r["scenes"][scene][phase] for r in group] for group in groups]))

print("\n### 百页文稿的两处回退与各轮波动\n")
print("每轮 P95 差值为新稿减原版，单位为毫秒。仅记录方向，三轮不能证明统计显著性。")
print("| 操作 | 阶段 | P95 中位数差 | 第 1 / 2 / 3 轮差值 | 方向 |")
print("| --- | --- | ---: | ---: | --- |")
for row in changes:
    if (row["scenario"], row["operation"]) not in {("longLetter", "script"), ("editing100p", "page2")}:
        continue
    deltas = " / ".join(f"{d:+g}" for d in row["pairedDeltaP95"])
    print(f'| {row["operation"]} | {row["phase"]} | {row["deltaP95"]:+g} | {deltas} | {row["direction"]} |')
# Field timing starts before setRangeText. Keep it separate from input
# events and the native responder. The extra candidate arm only changes the
# timer policy in this disposable probe, never the editor or its assertions.
print("\n### 长正文写入到连续两帧，含输入框自身处理\n")
print("每轮 24 次，先做 4 次预热。对照组仅改变测试中的排队方式，首帧和第二帧都是相对同一次写入的累计时间。")
print("| 焦点 | 阶段 | 原版 P95 | 候选 P95 | 候选强制提前 P95 | 候选三轮差值 |")
print("| --- | --- | ---: | ---: | ---: | ---: |")
windows = [[json.loads((base / f"fields-{side}-{n}.json").read_text()) for n in (1, 2, 3)] for side in ("base", "new")]
field_results = {}
for group, label in (("2770", "无焦点"), ("focused", "有焦点")):
    samples = {}
    for name, side, policy in (("base", 0, "actual"), ("new", 1, "actual"), ("early", 1, "early")):
        rows = windows[side]
        assert all(r["hosted"] and r["physicalDisplay"] is None and r["systemIME"] is None for r in rows)
        samples[name] = [r["phases"][f"{group}-{policy}"] for r in rows]
    rows = [s for arm in samples.values() for s in arm]
    assert len({s["pages"] for s in rows}) == 1
    assert all(s["fullMatch"] and s["focus"] == (group == "focused") for s in rows)
    assert all(s["first"]["n"] == s["next"]["n"] == 24 and s["first"]["p95"] <= s["next"]["p95"] for s in rows)
    field_results[group] = samples
    for key, phase in [("handler", "处理输入"), ("first", "第一帧"), ("next", "第二帧")]:
        values = [[row[key]["p95"] for row in samples[k]] for k in ("base", "new", "early")]
        deltas = " / ".join(f"{b-a:+g}" for a, b in zip(*values[:2]))
        print(f"| {label} | {phase} | " + " | ".join(f"{median(v):g}" for v in values) + f" | {deltas} |")

out = dict(schema=1, unit="ms", reference=reference, candidate=candidate, fieldTiming=field_results,
           physicalDisplay=None, systemIME=None, measurements=changes,
           offsetTraffic={"base": old_traffic, "new": new_traffic},
           notices={"base": probes[0]["notices"], "new": probes[1]["notices"]},
           restore={"base": probes[0]["restore"], "new": probes[1]["restore"]})
(base / "comparison.json").write_text(json.dumps(out, indent=2) + "\n")
