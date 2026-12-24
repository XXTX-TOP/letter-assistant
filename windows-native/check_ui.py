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
diag={'rawSamples':[], 'clockEvents':[], 'timebase':{}, 'timingDetail':[], 'steadyGuardDetail':[], 'summary':{}, 'failures':[]}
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
    assert meta['defaultMs']==100 and meta['pairs']==24 and meta['testDeadline']=='steady_clock' and meta['rearmBound']==32
    assert (folder/'ghost-idle-guards.txt').read_text(encoding='utf-8') == 'PASS actual native timer/paint, short burst, synthetic multi-Han IME, premature/stale timer, Esc/focus/selection/edit cancellation, ambiguity/privacy, Tab/Undo; steady deadline/rearm and reset proven; production default 100 old gate.'
    assert len(raw)==48, 'original 24 alternating real pairs missing'
    samples={100:[],75:[]}
    grouped={}
    for row in events:
        key=(int(row['pair']),int(row['case']),int(row['mode']))
        grouped.setdefault(key,[]).append(dict(event=row['event'],qpc=int(row['qpc']),tick=int(row['tick_ms']),due=int(row['due_ms']),gate=int(row['gate']),steady=int(row['steady_ns']),steadyDue=int(row['steady_due_ns']),rearmMs=int(row['rearm_ms'])))
    def check_gate(e):
        assert e['steadyDue']>0 and e['gate']==int(e['steady']>=e['steadyDue']),'steady acceptance not exact'
    def check_rearm(e,mode):
        assert e['steadyDue']>e['steady'] and e['gate']==0,'rearm not on an early event'
        remainder=(e['steadyDue']-e['steady']+999_999)//1_000_000
        assert e['rearmMs']==max(1,min(mode,remainder)),'bounded ceil remaining rearm changed'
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
            assert accepted['due']==arm_after['due'],'legacy tick snapshot changed during rearm'
            assert arm_after['steadyDue']>0 and accepted['steadyDue']==arm_after['steadyDue'],'steady deadline moved'
            assert accepted['steady']>=accepted['steadyDue'],'early steady deadline was accepted'
            for e in sequence:
                if e['event']=='timer':
                    assert e['steadyDue']==arm_after['steadyDue'],'timer moved deadline'
                    check_gate(e)
                elif e['event']=='rearm':
                    assert e['steadyDue']==arm_after['steadyDue'],'rearm moved deadline'
                    check_rearm(e,mode)
            assert sum(e['event']=='rearm' for e in sequence)<=meta['rearmBound'],'rearm bound exceeded'
            assert start['qpc']<=arm_before['qpc']<=arm_after['qpc']<=accepted['qpc']<=paint['qpc']<=end['qpc'],'QPC event order inconsistent'
            to_ms=lambda value:value*1000/meta['qpcFrequency']
            diag['timingDetail'].append({'pair':n,'case':n%6,'mode':mode,'elapsedMs':us/1000,
                'qpcSampleMs':to_ms(end['qpc']-start['qpc']),
                'qpcArmBeforeToGateMs':to_ms(accepted['qpc']-arm_before['qpc']),
                'qpcArmAfterToGateMs':to_ms(accepted['qpc']-arm_after['qpc']),
                'tickArmToGateMs':accepted['tick']-arm_after['tick'],
                'tickGateVsDueMs':accepted['tick']-arm_after['due'],
                'qpcGateToPaintMs':to_ms(paint['qpc']-accepted['qpc']),
                'steadyGateVsDueMs':(accepted['steady']-accepted['steadyDue'])/1_000_000,
                'rearms':sum(e['event']=='rearm' for e in sequence),
                'rejectedTimers':sum(e['event']=='timer' and e['gate']==0 for e in sequence)})
    # Separate real fixture guard runs: two actual burst commits establish
    # two increasing deadlines; explicit early delivery is refused/rearmed.
    # Cancellation controls produce no accepted timer or successful paint.
    for mode in (100,75):
        for case in range(8):
            seq=grouped[(-2,case,mode)]
            for e in seq:
                if e['event']=='timer':check_gate(e)
                elif e['event']=='rearm':check_rearm(e,mode)
            deadlines={e['steadyDue'] for e in seq if e['event']=='arm-after'}
            assert all(sum(e['event']=='rearm' and e['steadyDue']==due for e in seq)<=meta['rearmBound'] for due in deadlines),'guard rearm bound exceeded'
        burst=grouped[(-2,0,mode)]
        arms=[e for e in burst if e['event']=='arm-after']
        assert len(arms)==2 and arms[0]['steadyDue']<arms[1]['steadyDue'],'burst did not restart deadline'
        rejected=[e for e in burst if e['event']=='timer' and e['gate']==0 and e['steadyDue']==arms[1]['steadyDue']]
        rearmed=[e for e in burst if e['event']=='rearm' and e['steadyDue']==arms[1]['steadyDue']]
        assert rejected and rearmed,'synthetic early native message did not actually reject and rearm'
        for e in rejected:check_gate(e)
        for e in rearmed:check_rearm(e,mode)
        assert any(e['event']=='timer' and e['gate']==1 and e['steadyDue']==arms[1]['steadyDue'] and e['steady']>=e['steadyDue'] for e in burst),'new burst never reached its actual deadline'
        assert any(e['event']=='paint' and e['gate']==1 for e in burst),'burst real paint absent'
        ime=grouped[(-2,1,mode)];imeArms=[e for e in ime if e['event']=='arm-after']
        assert len(imeArms)==1 and any(e['event']=='paint' and e['gate']==1 for e in ime),'synthetic multi-Han commit did not arm once and paint'
        for case in range(2,6):
            seq=grouped[(-2,case,mode)]
            assert any(e['event']=='arm-after' for e in seq) and any(e['event']=='timer-no-pending' for e in seq),'cancelled old message not exercised'
            assert not any(e['event'] in ('timer','paint') and e['gate']==1 for e in seq),'cancelled deadline revived'
        diag['steadyGuardDetail'].append({'mode':mode,'burstDeadlines':[e['steadyDue'] for e in arms],
                                         'actualRejectedTimers':len(rejected),'actualRearms':len(rearmed),
                                         'imeArms':len(imeArms),'cancelledScenarios':4})
    paired=[old-new for old,new in zip(samples[100],samples[75])]
    summary={'pairs':24,'oldMedianMs':statistics.median(samples[100]),'newMedianMs':statistics.median(samples[75]),
             'oldP95Ms':p95(samples[100]),'newP95Ms':p95(samples[75]),'pairedMedianGainMs':statistics.median(paired),
             'oldMaxMs':max(samples[100]),'newMaxMs':max(samples[75]),'oldSamplesMs':samples[100],'newSamplesMs':samples[75],
             'acceptedEarlySteady':sum(x['steadyGateVsDueMs']<0 for x in diag['timingDetail']),
             'oldRearms':sum(x['rearms'] for x in diag['timingDetail'] if x['mode']==100),
             'newRearms':sum(x['rearms'] for x in diag['timingDetail'] if x['mode']==75)}
    diag['summary']=summary
    assert summary['acceptedEarlySteady']==0,'an accepted real timer preceded the monotonic deadline'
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
    print('Native idle steady diagnostic raw: '+payload,flush=True)
assert not diag['failures'], 'Native idle diagnostic did not pass; preserve production 100ms'
print('PASS native 75ms paired improvement, exact steady deadline/rearm, cancellation boundaries; production remains old 100ms.')
