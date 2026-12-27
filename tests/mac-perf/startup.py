"""Time module groups in temporary copies only. Never change a shipping bundle."""
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory
import json
import os
import platform
import shutil
import subprocess
import sys


# Only wrap named, synchronous functions, never collect field values or log
# arguments. Use both cumulative and first-call costs (nested, not additive).
def instrument():
    names = ("restore", "showBlocks", "render", "letterHeight", "updateSheets",
             "followInput", "zoom", "countPages", "resetMetrics")
    return """
;(()=>{
 const numbers=window.__startupCosts={};
 function timed(label,fn){
  const item=numbers[label]={count:0,total:0,first:0};
  return function(){
   const begin=performance.now();
   try{return fn.apply(this,arguments)}
   finally{
    const cost=performance.now()-begin;
    if(++item.count===1)item.first=cost;
    item.total+=cost;
   }
  };
 }
 """ + "\n".join(f"{name}=timed('{name}',{name});" for name in names) + """
 Element.prototype.getBoundingClientRect=timed('rect',Element.prototype.getBoundingClientRect);
 const target=document.getElementById('measure');
 const inner=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
 Object.defineProperty(target,'innerHTML',{...inner,set:timed('measureWrite',inner.set)});
})();
"""


def measure_copy(root, target):
    # The worker is stored before the single executable script. Locate the
    # actual source modules in build order, preserving strict mode.
    html = (root / "dist/macos/LetterAssistant.html").read_text()
    script = "<script>\n'use strict';"
    begin = html.rindex(script) + len(script)
    last = html.index("</script>", begin)
    markers = [(begin, "constants")]
    for name in ("diagnostics", "layout", "preview", "personal-fonts", "word-size", "marks-ui", "workspace",
                 "draft-shelf", "photo-drafts", "editor", "word-replacement", "project-editor", "peer-state",
                 "mac-vault", "mac-workspace", "log-trace", "log-ui"):
        prefix = (root / f"src/{name}.js").read_text()[:68]
        start = html.index(prefix, markers[-1][0], last)
        assert html[start - 1] == "\n" and html.count(prefix, begin, last) == 1
        markers.append((start, name))
    for label, start in (("rail", " const rail=$('catalog'),show="),
                         ("base-fonts", " // Chromium can cache a platform fallback"),
                         ("navigation", " const grouping=["),
                         ("first-restore", "restore(initial);"),
                         ("personal-font-set", "const songReady=Promise.all(")):
        assert html.count(start, begin, last) == 1
        markers.append((html.index(start, begin, last), label))
    markers.sort()
    markers.append((last, "finished"))
    for offset, label in reversed(markers):
        init = "window.__previewClock=[];" if offset == begin else ""
        code = f"\n;{init}window.__previewClock.push(['{label}',performance.now()]);\n"
        if label == "preview":
            code += instrument()
        html = html[:offset] + code + html[offset:]
    target.mkdir()
    for name in ("Song.ttf", "LetterFang.ttf"):
        shutil.copyfile(Path("fonts") / name, target / name)
    (target / "LetterAssistant.html").write_text(html)


def compare():
    subprocess.run(["/bin/bash", str(Path(__file__).resolve().parents[1] / "mac-ci-runtime.sh")], check=True)
    assert (platform.system(), platform.machine()) == ("Darwin", "arm64")
    temp = Path(os.environ["RUNNER_TEMP"])
    base = Path(sys.argv[1]).resolve()
    targets = {"startup": "18f90db3e30306ce063c87ff4f42ce20dd692e13",
               "startup15": "432b7d08d41613c1581234a7003ffc9598dea0a5"}
    assert subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip() == os.environ["GITHUB_SHA"]
    assert subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=base, text=True).strip() == targets[os.environ["PREVIEW_COMPARISON"]]
    subprocess.run([sys.executable, "build.py", "--macos"], check=True, cwd=base)
    data = {"base": [], "new": []}
    with TemporaryDirectory(dir=temp) as folder:
        for side, src in (("base", base), ("new", Path.cwd())):
            measure_copy(src, Path(folder) / side)
            revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=src, text=True).strip()
            (temp / "preview" / (side + ".sha")).write_text(revision + "\n")
        for i, order in enumerate((("base", "new"), ("new", "base"), ("new", "base"), ("base", "new"))):
            for side in order:
                page = Path(folder) / side / "LetterAssistant.html"
                dest = temp / "preview" / f"startup-{side}-{i}.json"
                subprocess.run([temp / "probe", page, Path("tests/mac-perf/startup.js").resolve(), dest], check=True)
                row = json.loads(dest.read_text())
                assert row["hosted"] and row["startup"]["physicalDisplay"] is None
                fields = {k: row[k] for k in ("appSetupMs", "webViewSetupMs", "webViewNavigationMs", "webViewLoadMs")}
                fields.update((k, v) for k, v in row["startup"].items() if isinstance(v, (int, float)))
                fields.update(row["startup"]["modules"])
                for name, costs in row["startup"]["costs"].items():
                    fields.update({f"{name}.{key}": value for key, value in costs.items()})
                data[side].append(fields)
    lines = ["### 启动分段 · GitHub 托管 WKWebView", "",
             "两版交替四次，每次启动独立测试进程。各行单独取中位数。原生与网页时钟不同，区间可能重叠。"
             "模块计时覆盖从该文件开头到下一处标记。首帧为字体就绪后首个测试回调，未测物理显示。", "",
             "函数计时含子调用，first 为首次，total 为累计，count 为次数。", "",
             "| 区间（毫秒）或次数 | 原版 | 候选 |", "|---|---:|---:|"]
    for key in data["base"][0]:
        a, b = (median(row[key] for row in data[side]) for side in ("base", "new"))
        lines.append(f"| {key} | {a:.1f} | {b:.1f} |")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
        summary.write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    compare()
