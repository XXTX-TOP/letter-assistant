"""Verify the superseded PR's local-render invariants with the current WebKit probe.

Keep this separate from report.py, whose broader current AppKit, startup and
field/offset tests require newer baselines. Only synthetic measurements are used.
"""
import json
import sys
from pathlib import Path
from statistics import median

base = Path(sys.argv[1])
reference = (base / "base.sha").read_text().strip()
candidate = (base / "new.sha").read_text().strip()
assert reference in {
    "7cfccd3c384af8dbdd98afe6ca1187451dc3e3a1",
    "f2df0534c57a51da11ccf42ea1dd9abb5c3e37ce",
}
groups = [
    [json.loads((base / f"{side}-{n}.json").read_text()) for n in (1, 2, 3)]
    for side in ("base", "new")
]
print(f"### 固定参考 {reference} → {candidate}，同一 Apple Silicon / WKWebView")
print("每组使用虚构样本交替测量三轮；帧回调不等于真实屏幕显示。")
print("| 文稿 | 页数 | 指标 | 基线 | 候选 |")
print("|---|---:|---|---:|---:|")
for scene in ("shortLetter", "photoLetter", "tenPages", "longLetter", "longPhotos"):
    rows = [[record["scenes"][scene] for record in group] for group in groups]
    assert len({row["pages"] for group in rows for row in group}) == 1, (scene, "page count changed")
    for row in rows[0] + rows[1]:
        assert row["fullMatch"], scene
        assert row["inputToFrame"]["n"] == 24 and row["compositionToFrame"]["n"] == 20, scene
    for row in rows[1]:
        assert row["formats"] == 1 and row["blockFormats"] == 0, scene
    for key, measure in (
        ("render", "p95"), ("batchPerEdit", "mean"), ("inputToFrame", "p95"),
        ("compositionToFrame", "p95"), ("formats", None), ("blockFormats", None),
    ):
        old, new = (
            median(row[key][measure] if measure else row[key] for row in group)
            for group in rows
        )
        print(f"| {scene} | {rows[1][0]['pages']} | {key} {measure or ''} | {old:.3f} | {new:.3f} |")
print("所有候选场景均保留单段格式化、零图片重排及完整重排等价。耗时单位 ms；不设人为加速阈值。")
