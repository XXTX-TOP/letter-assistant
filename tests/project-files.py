"""Inspect actual generated files, including internal relationships and lists."""
import json
import posixpath
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'skills/work-contact-letter/scripts'))
from verify import verify

root = Path(sys.argv[1])
w = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
for i in range(int(sys.argv[2])):
    folder = root / str(i)
    verify(folder)
    data = json.loads((folder / 'draft.json').read_text(encoding='utf-8'))
    with ZipFile(folder / 'letter.docx') as doc:
        members = set(doc.namelist())
        assert len(members) == len(doc.namelist())
        for rel in (n for n in members if n.endswith('.rels')):
            for link in ET.fromstring(doc.read(rel)):
                assert link.attrib.get('TargetMode') != 'External'
                target = posixpath.normpath(posixpath.join(posixpath.dirname(posixpath.dirname(rel)), link.attrib['Target']))
                assert target in members, (rel, target)
        for name in ('word/document.xml','word/header1.xml'):
            if name not in members:
                continue
            xmlpart = ET.fromstring(doc.read(name))
            for blip in xmlpart.iter('{http://schemas.openxmlformats.org/drawingml/2006/main}blip'):
                ext = blip.find('.//{http://schemas.microsoft.com/office/drawing/2016/SVG/main}svgBlip')
                if ext is None:
                    continue
                images = {q.get('Id'):q.get('Target') for q in ET.fromstring(doc.read('word/_rels/'+name.split('/')[-1]+'.rels'))}
                attr = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed'
                assert images[blip.get(attr)].endswith(('.jpeg','.png')) and images[ext.get(attr)].endswith('.svg')
        xml = ET.fromstring(doc.read('word/document.xml'))
        assert len(list(xml.iter(w+'sectPr'))) == 1
        if data.get('format') != 'project-document/v1':
            continue
        size = xml.find('.//'+w+'pgSz')
        original = data.get('request', {}).get('paper') == 'original'
        assert (size.get(w+'w'), size.get(w+'h')) == (('10320', '12940') if original else ('16838','11906') if data['kind']=='工程进度记录表' else ('11906', '16838'))
        if 'handover' in data:
            paras = list(xml.iter(w+'p'))
            heads = [p for p in paras if p.find(w+'pPr/'+w+'pStyle[@'+w+'val="Heading1"]') is not None]
            assert len(heads) == 7 and all(h.find(w+'pPr/'+w+'keepNext') is not None for h in heads)
            assert [p for p in paras if p.find(w+'pPr/'+w+'pageBreakBefore') is not None] == [heads[4]]
            assert paras[0].find('.//'+w+'pBdr/'+w+'bottom').get(w+'color') == '4F81BD'
            assert all(p.find(w+'pPr/'+w+'spacing').get(w+'lineRule') == 'auto' for p in paras)
            assert 'word/header1.xml' not in members and 'word/footer1.xml' not in members
            margins = xml.find('.//'+w+'pgMar')
            assert [margins.get(w+k) for k in ('top', 'bottom', 'left', 'right')] == ['1247', '1247', '1417', '1417']
        if 'daily' in data:
            paras = list(xml.iter(w+'p'))
            heads = [p for p in paras if p.find(w+'pPr/'+w+'pStyle[@'+w+'val="Heading1"]') is not None]
            assert len(heads) == 6 and all(h.find(w+'pPr/'+w+'keepNext') is not None for h in heads)
            assert all(p.find('.//'+w+'tbl') is None for p in paras)
            assert 'word/header1.xml' not in members
        if 'request' in data:
            margins = xml.find('.//'+w+'pgMar')
            assert margins.get(w+'left') == margins.get(w+'right')
            assert int(size.get(w+'w'))-2*int(margins.get(w+'left')) == 8620
            head = ET.fromstring(doc.read('word/header1.xml'))
            assert head.find('.//'+w+'pBdr/'+w+'bottom') is not None
            assert head.find('.//'+w+'tabs/'+w+'tab').get(w+'val') == 'right'
            assert ('word/_rels/header1.xml.rels' in members) == data['branding']
            paras = list(xml.iter(w+'p'))
            assert paras[2].find('.//'+w+'jc').get(w+'val') == ('both' if original else 'left')
            assert paras[-2].find('.//'+w+'keepNext') is not None
            assert paras[-3].find('.//'+w+'keepNext') is not None
            assert len(list(paras[-1].iter(w+'br'))) == 3
            assert int(paras[-1].find('.//'+w+'ind').get(w+'left')) > 0
        if data['layout'] == 'minutes':
            assert xml.find('.//'+w+'tbl') is not None
            assert next(xml.iter(w+'gridSpan')).get(w+'val') == '3'
            if data['rows']:
                assert xml.find('.//'+w+'tblHeader') is not None
        if 'job' in data:
            assert [p.get(w+'val') for p in xml.iter(w+'numId')] == ['1', '1', '2', '3']
            assert len(list(ET.fromstring(doc.read('word/numbering.xml')).iter(w+'num'))) == 3
        if 'rect' in data:
            p = list(xml.iter(w+'p'))
            assert p[-2].find('.//'+w+'keepNext') is not None
            assert p[-1].find('.//'+w+'keepLines') is not None
print(f'{sys.argv[2]} generated DOCX drafts, all XML and relationships verified')
