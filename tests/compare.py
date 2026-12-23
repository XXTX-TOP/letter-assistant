"""Evaluate repeated measurements, using the same runner and engine for both versions."""
from pathlib import Path
from statistics import median
import json
import sys
from layout_paired_gate import read as paired_layout, LIMIT as LAYOUT_LIMIT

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
        ('首次 10 页 Word ms',lambda x: x['exportMs'][0],.1)]:
    compare(label,median(map(metric,old)),median(map(metric,new)),limit)
a,b,observed=paired_layout(sys.argv[5], browser=new[0]['version'])
compare('100 页排版 P95 ms',a,b,LAYOUT_LIMIT)
compare('离线编辑器 bytes',*(Path(path).stat().st_size for path in sys.argv[3:5]),.15)
print()
print('- 100 页准确计时：独立隔离浏览器时钟，五组交错配对，每版每轮预热 16 次、采样 120 次；单位操作 P95 的三位以上精度由原始样本留存。15% 相对阈值不变。')
for i,(base,candidate) in enumerate(observed,1):
    print(f'- 配对 {i}：稳定版 {base:.4f} ms，本次 {candidate:.4f} ms')
print('- 旧计时口径（普通离线浏览器 24 次输入）仍保留事件时延、同步渲染及正确性指标，仅用作观察，不用亚毫秒量化值代替高精度 P95。')
for k in ['one','three','ten','hundred','photos','singleParagraph']:
    print('-',k,'同步排版 P95',median(x[k]['syncRenderMs']['p95'] for x in new),'ms')
print('- 连续 100 份内存 Word',median(x['batch']['ms'] for x in new),'ms')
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
