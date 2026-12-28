from pathlib import Path
from struct import unpack
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from pypdf import PdfReader
folder=Path('ui-proof')
ns='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
with ZipFile(folder/'marked.docx') as archive:
    doc=ET.fromstring(archive.read('word/document.xml'))
    marked=[run for run in doc.iter(ns+'r') if ''.join(run.itertext())=='现场复查']
    assert len(marked)==1
    props=marked[0].find(ns+'rPr')
    for key in ('b','u','color'):
        assert props.find(ns+key) is not None
    assert props.find(ns+'color').get(ns+'val')=='C00000'
page=PdfReader(folder/'marked.pdf',strict=True).pages[0]
assert '现场复查' in page.extract_text().replace('\n','')
assert len(list((folder/'Records').glob('*/登记.json')))==2
assert (folder/'editor.png').stat().st_size>10000
guide=(folder/'handbook.png').read_bytes()
assert guide.startswith(b'\x89PNG\r\n\x1a\n') and unpack('>II',guide[16:24])==(640,192*8)
assert len(guide)>10000 and not (folder/'handbook-version.txt').exists()
toolbar=(folder/'resize-toolbar.png').read_bytes()
assert toolbar.startswith(b'\x89PNG\r\n\x1a\n') and len(toolbar)>1500
print('Synthetic toolbar after drag:',unpack('>II',toolbar[16:24]))
print((folder/'resize-proof.txt').read_text(encoding='utf8'))
print('Hidden native handbook verified with eight illustrated topics and no startup prompt.')
print('Native editor retained selection, marks, two archived exports, and search text.')

assert (folder/'completion.txt').read_text(encoding='utf-8') == 'PASS native edit candidate, shared/explicit choices, undo, IME, privacy and stale guards.'
print('Native shared completion candidate acceptance/Undo verified in actual EDIT controls.')

assert (folder/'ghost.txt').read_text(encoding='utf-8') == 'PASS native painted caret ghost, real EDIT Tab/Undo, Esc, ambiguity, selection, IME, scroll, stale and clipping.'
print('Native caret annotation painted in a real window; EDIT Tab/Undo and cancellation guards verified.')

assert (folder/"latest-completion.txt").read_text(encoding="utf-8") == "PASS native original ghost Tab/Undo, qualified engineering order, ambiguity and protected context."

assert (folder/'history-learning.txt').read_text(encoding='utf-8') == 'PASS native public candidate history, actual stable timer, Undo, Backspace, IME/focus, primary, context, stale lock and off/clear.'
assert (folder/'completion-preferences.v1.txt').read_bytes() == b'v1\n0\n'
print('Native opt-in public preference history, real 2-second EDIT transaction, Undo/Backspace and locked storage verified.')

# Installed synthetic proof: actual time-to-visible native edit/paint. Both
# intervals use the same production monotonic deadline; the 100ms reference
# is not the historical coarse-clock build. Never relax the original bounds.
import csv, math, statistics, json
result={'samples':[], 'guards':[], 'summary':{}, 'failures':[]}
def read_timing(name):
    with (folder/name).open(encoding='utf-8',newline='') as stream:
        return list(csv.DictReader(stream))
def percentile95(values):
    return sorted(values)[math.ceil(.95*len(values))-1]
try:
    result['samples']=samples=read_timing('ghost-production-paired.csv')
    result['guards']=guards=read_timing('ghost-production-guards.csv')
    assert (folder/'ghost-production-guards.txt').read_text(encoding='utf-8') == 'PASS native production steady 75 default; paired steady 100 reference, 24 alternating real pairs, exact future deadline, early rearm, cancellation, real paint, synthetic IME and Tab/Undo.'
    assert len(samples)==48, '24 actual paired samples missing'
    limits={100:[],75:[]}
    for n in range(24):
        pair=samples[n*2:n*2+2]
        assert [int(r['mode']) for r in pair]==([100,75] if n%2==0 else [75,100]),'paired mode order'
        assert all(int(r['pair'])==n and int(r['case'])==n%6 for r in pair),'fixed six real scenarios'
        for r in pair:
            mode=int(r['mode']);elapsed=int(r['microseconds']);start=int(r['start_ns']);deadline=int(r['deadline_ns']);end=int(r['completed_ns']);rearms=int(r['early_rearms'])
            limits[mode].append(elapsed/1000)
            if not ((mode-5)*1000<=elapsed<1_000_000 and deadline-start>=mode*1_000_000 and end>=deadline and (end-start)//1000==elapsed and 0<=rearms<=32):
                result['failures'].append({'reason':'native timing or deadline bound','pair':n,'mode':mode,'case':n%6})
    names=['burst-early','burst-paint','ime-paint','esc','focus','select','replace','ambiguity','privacy']
    assert len(guards)==18
    for i,mode in enumerate((100,75)):
        rows=guards[i*9:i*9+9]
        assert [r['guard'] for r in rows]==names and all(int(r['mode'])==mode and r['passed']=='1' for r in rows),'actual safety guards missing'
        early,paint,ime=rows[:3]
        first=int(early['first_deadline_ns']);last=int(early['last_deadline_ns']);before=int(early['before_ns']);after=int(early['after_ns'])
        assert first<last and before<=after<last and int(early['rearms'])==1,'early native message did not rearm with unchanged deadline'
        assert int(paint['last_deadline_ns'])==last and int(paint['after_ns'])>=last,'restarted burst actual paint'
        assert int(ime['first_deadline_ns'])==0 and int(ime['before_ns'])<int(ime['last_deadline_ns'])<=int(ime['after_ns']),'IME only committed deadline actual paint'
        for r in rows[3:7]:
            assert int(r['first_deadline_ns'])>0 and int(r['last_deadline_ns'])==0 and int(r['after_ns'])>=int(r['first_deadline_ns']) and int(r['rearms'])==0,'cancelled timer revived'
    old,new=limits[100],limits[75]
    result['summary']=summary={'pairs':24,'reference':'steady 100ms','candidate':'steady 75ms','oldMedianMs':statistics.median(old),'newMedianMs':statistics.median(new),
        'oldP95Ms':percentile95(old),'newP95Ms':percentile95(new),'pairedMedianGainMs':statistics.median([a-b for a,b in zip(old,new)]),
        'earlyPaints':sum(int(r['completed_ns'])<int(r['deadline_ns']) for r in samples),
        'oldObservedRearms':sum(int(r['early_rearms']) for r in samples if r['mode']=='100'),
        'newObservedRearms':sum(int(r['early_rearms']) for r in samples if r['mode']=='75')}
    if not summary['pairedMedianGainMs']>=10 or not summary['newMedianMs']<summary['oldMedianMs']:
        result['failures'].append({'reason':'original paired median gain requirement'})
    if summary['newP95Ms']>summary['oldP95Ms']:
        result['failures'].append({'reason':'original tail must not regress'})
except (AssertionError,OSError,ValueError,TypeError,KeyError,IndexError) as exc:
    result['failures'].append({'reason':'validation error','detail':str(exc) or type(exc).__name__})
finally:
    text=json.dumps(result,separators=(',',':'))
    (folder/'ghost-production-timing.json').write_text(text+'\n',encoding='utf-8')
    print('Native production steady raw: '+text,flush=True)
assert not result['failures'],'Production native steady timing/guard proof failed'
print('PASS production steady 75ms, original paired improvement/tail and exact deadline guard.')
