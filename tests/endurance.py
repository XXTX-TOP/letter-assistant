"""Summarize the browser log. Count only a completed run of the requested duration."""
import json
import sys
from pathlib import Path

rows = [json.loads(s) for s in Path(sys.argv[1]).read_text().splitlines() if s.strip()]
minutes = int(sys.argv[2])
last = rows[-1]
if not last.get("complete") or last["elapsed"] < (minutes * 60 - 1) * 1000:
    sys.exit("未完成指定时长")
if sys.argv[3:] == ["letters"]:
    passes = last["pass"]
    if passes != len(rows) - 1 or passes < 1 or last["docs"] != 10 * passes or last["word"] != passes:
        sys.exit("函件轮次或数量不符")
    print("## 工作联系函断网长测结果")
    print(f'持续 {last["elapsed"]/60000:.2f} 分钟，打开并重置 {last["docs"]:,} 份函件，生成 {last["word"]:,} 份 Word。')
    print(f'回收后 JS 堆峰值 {max(r["usedSize"] for r in rows[:-1])/1048576:.2f} MiB。')
    sys.exit(0)
kinds = len(rows[0]["pages"])
passes = last["pass"]
if kinds < 25 or passes != minutes * 6 or last["docs"] != kinds * passes or last["edits"] != last["docs"] * 6:
    sys.exit("实际轮次、模板数、文书数或编辑数不符")
print("## 公文离线长测结果")
print(f'持续 {last["elapsed"]/60000:.2f} 分钟，覆盖 {kinds} 个场景，共 {passes} 轮。')
print(f'累计打开 {last["docs"]:,} 份文书，模拟编辑 {last["edits"]:,} 次，轮换生成 {passes} 份 Word。')
print(f'每轮输入到下一帧的 P95 延时中，最大值为 {last["maxP95"]:.1f} 毫秒。')
print(f'强制回收后的 JS 堆从 {last["base"]/1048576:.2f} MiB 起，峰值 {last["peak"]/1048576:.2f} MiB。')
print('统计范围为 GitHub 托管的 Chrome 浏览器。JS 堆不代表整个应用的常驻内存。')
