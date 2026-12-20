"""Compare matched runs. Only anonymized counters and timing samples are used."""
import json
import sys
from pathlib import Path
from statistics import median

base = Path(sys.argv[1])
groups = [[json.loads((base / f"{side}-{n}.json").read_text()) for n in (1, 2, 3)] for side in ("base", "new")]
print("### GitHub Apple Silicon · WKWebView")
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
