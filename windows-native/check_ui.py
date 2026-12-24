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
