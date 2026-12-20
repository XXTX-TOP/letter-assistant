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
if len(old)!=len(new) or any(x['batch']['count']!=100 for x in old+new):
    raise ValueError('两版须使用相同轮数，每轮各生成 100 份内存文档')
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
previous,current=(median(x['batch']['ms'] for x in samples) for samples in (old,new))
print(f'- 连续 100 份内存 Word，稳定版 {previous:g} ms，本次 {current:g} ms')
print('- 1000 次草稿开关',median(x['cycles']['ms'] for x in new),'ms')
for label, key in [('100 页第 80 页输入事件 P95', 'dispatched'), ('第 80 页同步排版 P95', 'render'),
                   ('第 80 页输入到预览回调 P95', 'eventToPreview')]:
    a,b=(median(row['pageEdit'][key]['p95'] for row in data) for data in (old,new))
    print(f'- {label}，稳定版 {a:g} ms，本次 {b:g} ms')
for label, key in [('重新格式化的段落', 'formatted'), ('复用页', 'retained'), ('正文节点改动', 'mutations'), ('重测段落', 'measures')]:
    a,b=(median(row['pageEdit'][key] for row in data) for data in (old,new))
    print(f'- 第 80 页等长替换，{label}，稳定版 {a:g}，本次 {b:g}')
for row in new:
    p = row['pageEdit']
    if not (p['pages']==p['retained']==100 and p['mutations']==p['formatted']==1 and p['measures']<=1
            and p['fullComparisons']==3 and p['eventToPreview']['p95']<=100):
        failed.append('第 80 页局部重排或事件延迟')
print('- 预览回调为浏览器帧内的应用测量，未计入屏幕扫描输出。')
if failed:
    sys.exit('超过阈值，请复测 '+', '.join(failed))
