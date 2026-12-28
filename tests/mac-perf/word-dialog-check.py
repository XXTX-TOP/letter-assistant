"""Independently verify the saved DOCX packages. Never extract archive paths."""
import hashlib
import json
import posixpath
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verify_doc(path, case, sha):
    data = path.read_bytes()
    require(len(data) == case['bytes'] and digest(data) == sha, 'disk vs archive')
    with zipfile.ZipFile(path) as doc:
        require(doc.testzip() is None and len(set(doc.namelist())) == len(doc.namelist()), 'ZIP entries')
        rels = ET.fromstring(doc.read('word/_rels/document.xml.rels'))
        targets = {r.attrib['Id']: r.attrib['Target'] for r in rels if r.attrib['Type'].endswith('/image')}
        body = ET.fromstring(doc.read('word/document.xml')).find(W+'body')
        paragraphs = list(body.iter(W+'p'))
        text = [''.join(t.text or '' for t in p.iter(W+'t')) for p in paragraphs]
        for field in ('工作联系函', '文件编号:'+case['number'], '主题：'+case['subject'], case['body']):
            require(sum(field in line for line in text) == 1, 'Word field: '+field)
        photos = case['photos']
        require(len(set(photos)) == len(photos) == len(case['captions']), 'original count')
        pairs = []
        for i, paragraph in enumerate(paragraphs):
            for image in paragraph.iter(A+'blip'):
                target = targets[image.attrib[R+'embed']]
                media = posixpath.normpath(posixpath.join('word', target))
                require(media.startswith('word/media/'), 'non-local media')
                photo = digest(doc.read(media))
                # Legacy letterhead is itself a JPEG in the first paragraph.
                if i == 0:
                    require(photo not in photos, 'photo in letterhead')
                    continue
                pairs.append((photo, text[i+1]))
        require(pairs == list(zip(photos, case['captions'])), 'picture order/bytes/caption')
        require([s for s in text if s.startswith('合成附图')] == case['captions'], 'extra captions')


def verify(root, *, fixture=False):
    proof = json.loads((root/'proof.json').read_text(encoding='utf-8'))
    editor, panels = proof['editor'], proof['panels']
    require(proof['status'] == 'saved' and editor['ok'] and len(editor['cases']) == 2, 'editor')
    require(len(panels) == len(editor['clicks']) == 4, 'panel count')
    folder = root/'exports'
    require(not folder.is_symlink() and {p.name for p in folder.iterdir()} == set(editor['hashes'])
            and len(editor['hashes']) == 2, 'file set')
    checked = []
    for i, case in enumerate(editor['cases']):
        name = ('20260102-001-合成单页核对函.docx', '20260102-002-合成附图核对函.docx')[i]
        require(case['name'] == name and not (folder/name).is_symlink(), 'save location')
        require(case['number'] == 'TEST-2026-01-00'+str(i+1) and case['afterCancel'] == i
                and case['afterSave'] == i+1, 'number and ledger')
        require(case['pages'] > 0 and (i or case['pages'] == 1), 'preview page count')
        require(case['captions'] == ['合成附图'+str(j+1) for j in range(4*i)], 'expected captions')
        delays = []
        fixture_delay = None
        for offset, response in enumerate(('cancelled', 'approved')):
            index = 2*i + offset
            panel = panels[index]
            if fixture and offset == 1:
                require(panel['intent'] == 'fixture' and panel['response'] == 'test-destination'
                        and panel['name'] == name and panel['visible'] is False
                        and 'shownMs' not in panel and 'callback' not in panel, 'explicit test destination')
                selected = panel['selectedMs']
                require(editor['clicks'][index] <= selected <= case['receiptMs'] + 1, 'destination timing')
                fixture_delay = round(max(0, case['receiptMs'] - selected), 2)
                continue
            require(panel['name'] == name and panel['response'] == response and
                    all(panel[k] for k in ('attached', 'visible', 'located', 'named')), 'real sheet')
            delay = panel['shownMs']-editor['clicks'][index]
            require(0 <= delay <= 90000, 'click timing')
            delays.append(round(delay, 2))
        sha = editor['hashes'][name]
        verify_doc(folder/name, case, sha)
        checked.append(dict(name=name, number=case['number'], sha256=sha, previewPages=case['pages'],
                            photos=len(case['photos']), clickToSheetMs=delays))
        if fixture:
            checked[-1]['testDestinationToReceiptMs'] = fixture_delay
    return dict(status='verified-fixture-destination' if fixture else 'verified',
                nativeCancel=True, nativeSaveConfirmed=not fixture, documents=checked)


if __name__ == '__main__':
    require(len(sys.argv) == 2 or (len(sys.argv) == 3 and sys.argv[2] == '--test-destination'), 'usage')
    print(json.dumps(verify(Path(sys.argv[1]), fixture=len(sys.argv) == 3), ensure_ascii=False))
