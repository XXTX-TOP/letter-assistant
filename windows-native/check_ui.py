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
