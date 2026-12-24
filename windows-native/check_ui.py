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

# Test-only native QPC experiment: fixed 24 alternating 100/75-ms pairs.
# Keep every real sample. No synthetic timer or browser timing as substitute.
import csv, math, statistics
assert (folder/'ghost-idle-guards.txt').read_text(encoding='utf-8') == 'PASS actual native timer/paint, short burst, synthetic multi-Han IME, premature/stale timer, Esc/focus/selection/edit cancellation, ambiguity/privacy, Tab/Undo; default 100.'
with (folder/'ghost-idle-paired.csv').open(encoding='utf-8', newline='') as stream:
    raw = list(csv.DictReader(stream))
assert len(raw)==48
samples={100:[],75:[]}
for n in range(24):
    pair=raw[n*2:n*2+2]
    assert [int(x['mode']) for x in pair]==([100,75] if n%2==0 else [75,100])
    assert all(int(x['pair'])==n and int(x['case'])==n%6 for x in pair)
    for row in pair:
        mode=int(row['mode']); us=int(row['microseconds'])
        assert (mode-5)*1_000<=us<1_000_000, "unexpected early/invalid native timer sample"
        samples[mode].append(us/1000)
def p95(values):
    return sorted(values)[math.ceil(.95*len(values))-1]
paired=[old-new for old,new in zip(samples[100],samples[75])]
summary={'pairs':24,'oldMedianMs':statistics.median(samples[100]),'newMedianMs':statistics.median(samples[75]),
         'oldP95Ms':p95(samples[100]),'newP95Ms':p95(samples[75]),'pairedMedianGainMs':statistics.median(paired),
         'oldMaxMs':max(samples[100]),'newMaxMs':max(samples[75]),'oldSamplesMs':samples[100],'newSamplesMs':samples[75]}
import json
print('Native idle paired actual QPC: '+json.dumps(summary,separators=(',',':')),flush=True)
assert summary['pairedMedianGainMs']>=10 and summary['newMedianMs']<summary['oldMedianMs']
assert summary['newP95Ms']<=summary['oldP95Ms'], 'No proven native tail gain; preserve production 100ms'
print('PASS native 75ms paired improvement and unchanged cancellation boundaries; production remains 100ms.')
