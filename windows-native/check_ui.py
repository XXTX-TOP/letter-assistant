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

# Test-only diagnostic. Log all actual samples before the original performance
# thresholds are enforced, even if a timing bound fails. No document data.
import csv, math, statistics, json
diag={'rawSamples':[], 'clockEvents':[], 'timebase':{}, 'timingDetail':[], 'summary':{}, 'failures':[]}
def load_csv(name):
    with (folder/name).open(encoding='utf-8', newline='') as stream:
        return list(csv.DictReader(stream))
def p95(values):
    return sorted(values)[math.ceil(.95*len(values))-1]
try:
    diag['rawSamples']=raw=load_csv('ghost-idle-paired.csv')
    diag['clockEvents']=events=load_csv('ghost-idle-clock-events.csv')
    diag['timebase']=meta=json.loads((folder/'ghost-idle-qpc-meta.json').read_text(encoding='utf-8'))
    assert meta['qpcFrequency']>0 and meta['steadyPeriodNumerator']>0 and meta['steadyPeriodDenominator']>0
    assert meta['defaultMs']==100 and meta['pairs']==24
    assert (folder/'ghost-idle-guards.txt').read_text(encoding='utf-8') == 'PASS actual native timer/paint, short burst, synthetic multi-Han IME, premature/stale timer, Esc/focus/selection/edit cancellation, ambiguity/privacy, Tab/Undo; default 100.'
    assert len(raw)==48, 'original 24 alternating real pairs missing'
    samples={100:[],75:[]}
    grouped={}
    for row in events:
        key=(int(row['pair']),int(row['case']),int(row['mode']))
        grouped.setdefault(key,[]).append(dict(event=row['event'],qpc=int(row['qpc']),tick=int(row['tick_ms']),due=int(row['due_ms']),gate=int(row['gate'])))
    for n in range(24):
        pair=raw[n*2:n*2+2]
        assert [int(x['mode']) for x in pair]==([100,75] if n%2==0 else [75,100]),'original alternating mode order changed'
        assert all(int(x['pair'])==n and int(x['case'])==n%6 for x in pair),'original pair/scenario changed'
        for row in pair:
            mode=int(row['mode']); us=int(row['microseconds']); samples[mode].append(us/1000)
            # Preserve the unchanged original timing bound, but do not
            # abort before saving the other 47 measurements.
            if not (mode-5)*1000<=us<1_000_000:
                diag['failures'].append({'reason':'unexpected early/invalid native timer sample','pair':n,'case':n%6,'mode':mode,'microseconds':us})
            sequence=grouped[(n,n%6,mode)]
            first=lambda name:next(e for e in sequence if e['event']==name)
            start,arm_before,arm_after,end=[first(name) for name in ('sample-start','arm-before','arm-after','sample-end')]
            accepted=next(e for e in sequence if e['event']=='timer' and e['gate']==1)
            paint=next(e for e in sequence if e['event']=='paint' and e['gate']==1)
            assert arm_after['due']==arm_after['tick']+mode,'actual due calculation changed'
            assert accepted['due']==arm_after['due'] and accepted['tick']>=accepted['due'],'timer gate trace inconsistent'
            assert all(e['gate']==int(e['tick']>=e['due']) for e in sequence if e['event']=='timer'),'timer acceptance trace inconsistent'
            assert start['qpc']<=arm_before['qpc']<=arm_after['qpc']<=accepted['qpc']<=paint['qpc']<=end['qpc'],'QPC event order inconsistent'
            to_ms=lambda value:value*1000/meta['qpcFrequency']
            diag['timingDetail'].append({'pair':n,'case':n%6,'mode':mode,'elapsedMs':us/1000,
                'qpcSampleMs':to_ms(end['qpc']-start['qpc']),
                'qpcArmBeforeToGateMs':to_ms(accepted['qpc']-arm_before['qpc']),
                'qpcArmAfterToGateMs':to_ms(accepted['qpc']-arm_after['qpc']),
                'tickArmToGateMs':accepted['tick']-arm_after['tick'],
                'tickGateVsDueMs':accepted['tick']-arm_after['due'],
                'qpcGateToPaintMs':to_ms(paint['qpc']-accepted['qpc']),
                'rejectedTimers':sum(e['event']=='timer' and e['gate']==0 for e in sequence)})
    paired=[old-new for old,new in zip(samples[100],samples[75])]
    summary={'pairs':24,'oldMedianMs':statistics.median(samples[100]),'newMedianMs':statistics.median(samples[75]),
             'oldP95Ms':p95(samples[100]),'newP95Ms':p95(samples[75]),'pairedMedianGainMs':statistics.median(paired),
             'oldMaxMs':max(samples[100]),'newMaxMs':max(samples[75]),'oldSamplesMs':samples[100],'newSamplesMs':samples[75]}
    diag['summary']=summary
    # Exactly the prior thresholds, including the tail bound. Failure remains
    # a non-passing diagnostic, never an authorization to change production.
    if not(summary['pairedMedianGainMs']>=10 and summary['newMedianMs']<summary['oldMedianMs']):
        diag['failures'].append({'reason':'No proven native median gain; preserve production 100ms'})
    if not summary['newP95Ms']<=summary['oldP95Ms']:
        diag['failures'].append({'reason':'No proven native tail gain; preserve production 100ms'})
except (AssertionError,ValueError,TypeError,KeyError,StopIteration,OSError) as exc:
    diag['failures'].append({'reason':'diagnostic validation failed','detail':str(exc) or type(exc).__name__})
finally:
    payload=json.dumps(diag,separators=(',',':'))
    (folder/'ghost-idle-diagnostic.json').write_text(payload+'\n',encoding='utf-8')
    print('Native idle ARM64 diagnostic raw: '+payload,flush=True)
assert not diag['failures'], 'Native idle diagnostic did not pass; preserve production 100ms'
print('PASS native 75ms paired improvement, traced timebases, and unchanged cancellation boundaries; production remains 100ms.')
