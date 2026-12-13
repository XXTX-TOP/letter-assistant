"""Evaluate repeated measurements, using the same runner and engine for both versions."""
from pathlib import Path
from statistics import median
import json
import sys

def measurements(folder):
    data = [json.loads(f.read_text()) for f in sorted(Path(folder).glob('run*.json'))]
    assert len(data)>=3 and len({x['version'] for x in data})==1
    return data

old, new = map(measurements, sys.argv[1:3])
assert old[0]['version']==new[0]['version']
print('### 离线基准 · Chromium '+new[0]['version'])
print('| 指标 | 稳定版 | 本次 | 变化 | 结论 |')
print('|--|--:|--:|--:|--|')
failed=[]
def compare(label,a,b,limit):
    ratio=(b-a)/max(a,.001)
    result='失败' if ratio>limit else ('注意' if ratio>.05 else '通过')
    print(f'| {label} | {a:g} | {b:g} | {ratio:+.1%} | {result} |')
    if result=='失败':
        failed.append(label)

for label,metric,limit in [
        ('页面和字体就绪 ms',lambda x: median(x['startup']),.15),
        ('空闲 JS 堆 bytes',lambda x: x['idleJsBytes'],.15),
        ('首次 10 页 Word ms',lambda x: x['exportMs'][0],.1),
        ('100 页排版 P95 ms',lambda x: x['hundred']['syncRenderMs']['p95'],.15)]:
    compare(label,median(map(metric,old)),median(map(metric,new)),limit)
compare('离线编辑器 bytes',*(Path(path).stat().st_size for path in sys.argv[3:5]),.15)
print()
for k in ['one','three','ten','hundred','photos','singleParagraph']:
    print('-',k,'同步排版 P95',median(x[k]['syncRenderMs']['p95'] for x in new),'ms')
print('- 连续 100 份内存 Word',median(x['batch']['ms'] for x in new),'ms')
print('- 1000 次草稿开关',median(x['cycles']['ms'] for x in new),'ms')
if failed:
    sys.exit('超过阈值，请复测 '+', '.join(failed))
