"""List the measured ranks separately. Do not compare differently sized inputs."""
import json
import os
from pathlib import Path

base = Path(os.environ["RUNNER_TEMP"])
application = json.loads((base / "assistant.json").read_text(encoding="utf8"))
rime = json.loads((base / "rime.json").read_text(encoding="utf8"))
rows = application["output"]
if len(rows) != 6 or {row["id"] for row in rows} != set(rime["samples"]):
    raise ValueError("Mismatched test sets")
lines = [
    "### 拼音选词与已上屏正文续写",
    "",
    "单元格中的数字表示目标在前五候选中的位置，空缺用「—」表示。两边的输入方式不同，排名不可相减。",
    "",
    "| 目标词 | 全拼 | 朙月拼音简体 | 助手已上屏文字 | 待续写 | 完全匹配 | 候选开头匹配 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
]
for sample in rows:
    control = rime["samples"][sample["id"]]
    if not (sample["left"] + sample["target"]).endswith(control["target"]):
        raise ValueError("Target mismatch")
    values = (control["target"], control["keys"], control["steps"][-1]["exactSimplified"],
              sample["left"], sample["target"], sample["exactRank"], sample["startsWithRank"])
    lines.append("| " + " | ".join(str(v or "—") for v in values) + " |")
lines += ["", "本测试使用临时空词库和合成稿件。未加载个人词典，未测系统输入法窗口或用户输入速度。"]
text = "\n".join(lines) + "\n"
with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf8") as summary:
    summary.write(text)
print(text)
