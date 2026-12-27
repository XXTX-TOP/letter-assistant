"""Check the exact bytes observed at the finish timestamp, not a later reread."""
from hashlib import sha256
from io import BytesIO
from xml.etree import ElementTree as ET
from zipfile import ZipFile

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'


def verify(raw, expected):
    with ZipFile(BytesIO(raw)) as doc:
        names = set(doc.namelist())
        assert len(names) == len(doc.namelist()) and doc.testzip() is None
        xml = {n: ET.fromstring(doc.read(n)) for n in names if n.endswith(('.xml', '.rels'))}
        assert not any(n.startswith('word/fonts/') for n in names)
        main = 'word/document.xml'
        assert any(r.get('Type', '').endswith('/officeDocument') and r.get('Target') == main
                   for r in xml['_rels/.rels'])
        assert any(r.get('PartName') == '/' + main and
                   r.get('ContentType', '').endswith('wordprocessingml.document.main+xml')
                   for r in xml['[Content_Types].xml'])
        body = xml[main].find(W+'body')
        rels = list(xml['word/_rels/document.xml.rels'])
        parts = {r.attrib['Id']: r for r in rels}
        assert len(parts) == len(rels)
        for rel in rels:
            assert rel.get('TargetMode') != 'External' and 'word/'+rel.attrib['Target'] in names
        section, = body.findall(W+'sectPr')
        size = section.find(W+'pgSz')
        assert (size.get(W+'w'), size.get(W+'h')) == ('11906', '16838')
        reference = section.find(W+'footerReference')
        assert reference is not None and reference.get(R+'id') in parts, 'missing footer reference'
        footer = parts[reference.attrib[R+'id']]
        assert footer.attrib['Type'].endswith('/footer')
        fields = {t.text.split()[0] for t in xml['word/'+footer.attrib['Target']].iter(W+'instrText')}
        assert {'PAGE', 'NUMPAGES'} <= fields
        assert body.find(W+'tbl') is not None and 'word/styles.xml' in xml
        paras = body.findall(W+'p')
        text = [''.join(t.text or '' for t in p.iter(W+'t')) for p in paras]
        title = '主题：'+expected['subject']
        assert text.count('工作联系函') == text.count(title) == 1
        start = text.index(title)+1
        content = ['示例巡查组：', *expected['body']]
        assert text[start:start+len(content)] == content, 'body or paragraph order changed'
        end = start+len(content)
        assert text[end+2*len(expected['images']):] == ['合成项目服务中心2026年1月12日']
        images, captions = expected['images'], expected['captions']
        found = [(i, b.attrib[R+'embed']) for i, p in enumerate(paras) for b in p.iter(A+'blip')]
        assert len(found) == len(list(body.iter(A+'blip'))) == len(images) == len(captions)
        assert len(set(images)) == len(images) == expected['previewPages']-1
        targets = set()
        for n, (i, key) in enumerate(found):
            assert i == end+2*n and text[i+1] == captions[n] and text.count(captions[n]) == 1
            rel = parts[key]
            assert rel.attrib['Type'].endswith('/image')
            target = 'word/'+rel.attrib['Target']
            assert sha256(doc.read(target)).hexdigest() == images[n], 'different original image'
            targets.add(target)
        assert targets == {n for n in names if n.startswith('word/media/')}
        assert sum(r.attrib['Type'].endswith('/image') for r in rels) == len(images)
        return dict(bytes=len(raw), sha256=sha256(raw).hexdigest(), xmlParts=len(xml),
                    bodyParagraphs=len(expected['body']), originalImages=len(targets))
