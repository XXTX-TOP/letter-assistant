"""Inspect the fixed file saved by the installed renderer with independent parsers."""
import os
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from io import BytesIO
from fontTools.ttLib import TTFont

assert os.environ['RUNNER_ENVIRONMENT'] == 'github-hosted'
root = Path(os.environ['RUNNER_TEMP']) / 'linux-evidence'
ns = '{http://www.ofdspec.org/2016}'
with ZipFile(root / 'unsigned.ofd') as archive:
    members = set(archive.namelist())
    assert len(members) == len(archive.namelist()) and archive.testzip() is None
    def xml(name):
        raw = archive.read(name)
        assert b'<!' not in raw and b'file:' not in raw and b'https:' not in raw
        result = ET.fromstring(raw)
        assert all(node.tag.startswith(ns) for node in result.iter())
        return result
    index = xml('OFD.xml')
    assert index.attrib == {'Version': '1.0', 'DocType': 'OFD'}
    assert index.findtext('.//' + ns + 'DocRoot') == 'Doc_0/Document.xml'
    assert len(index.findtext('.//' + ns + 'DocID')) == 32
    doc = xml('Doc_0/Document.xml')
    assert doc.findtext('.//' + ns + 'PhysicalBox') == '0 0 210 297'
    assert doc.findtext('.//' + ns + 'ContentBox') == '28 37 156 225'
    assert doc.findtext('.//' + ns + 'PublicRes') == 'PublicRes.xml'
    props = {e.get('Name'):e.text for e in index.iter(ns + 'CustomData')}
    assert props['LA.signatureStatus'] == 'Unsigned' and props['LA.fontMode'] == 'OpenProof'
    assert props['LA.gov.number'] == '示办〔2026〕1号' and props['LA.gov.signer'] == '示例甲'
    assert props['LA.gov.urgency'] == '加急' and index.find('.//' + ns + 'Signatures') is None
    x, y, w, h = map(float, props['LA.seal.boundaryMM'].split())
    assert w == h == 40 and 28 <= x <= 144.01 and 37 <= y <= 222.01
    resources = xml('Doc_0/PublicRes.xml')
    assert resources.get('BaseLoc') == 'Res'
    allowed = {'OFD.xml', 'Doc_0/Document.xml', 'Doc_0/PublicRes.xml'}
    ids, coverage = set(), {}
    def register(element):
        key = element.attrib['ID']
        assert key.isdecimal() and int(key) > 0 and key not in ids
        ids.add(key)
        return key
    for e in resources.iter(ns+'Font'):
        fid = register(e)
        name = 'Doc_0/Res/' + e.findtext(ns + 'FontFile')
        assert name == 'Doc_0/Res/font-' + fid + '.ttf'
        allowed.add(name)
        data = archive.read(name)
        font = TTFont(BytesIO(data))
        assert font['name'].getDebugName(6) == e.get('FontName')
        original = {'LetterFang-Regular':'LetterFang.ttf', 'LetterSong-Regular':'Song.ttf'}[e.get('FontName')]
        with TTFont(Path('fonts') / original) as source:
            # Preserve the actual permission bits. Letter Fang uses editable
            # embedding (8), Letter Song uses installable embedding (0).
            perm = source['OS/2'].fsType
            assert perm in (0, 8) and font['OS/2'].fsType == perm and len(data) < 1000000
        coverage[fid] = font.getBestCmap()
        assert 1 < len(coverage[fid]) < 300
    assert len(coverage) == 2
    pages = list(doc.iter(ns+'Page'))
    assert len(pages) >= 2 and props['LA.seal.pageID'] == pages[-1].get('ID')
    content = []
    for i, page in enumerate(pages, 1):
        register(page)
        name = 'Doc_0/' + page.get('BaseLoc')
        assert name == f'Doc_0/Pages/Page_{i-1}/Content.xml'
        allowed.add(name)
        body = xml(name)
        for obj in body.iter():
            if 'ID' in obj.attrib:
                register(obj)
        parts = []
        for obj in body.iter(ns+'TextObject'):
            t = obj.find(ns+'TextCode')
            assert t.text and len(t.get('DeltaX','').split()) == len(t.text)-1
            assert all(ord(c) in coverage[obj.get('Font')] for c in t.text)
            assert 0 < float(t.get('X')) < 210 and 0 < float(t.get('Y')) < 297
            parts.append(t.text)
        assert parts[-1] == f'— {i} —', parts[-1]
        assert (float(t.get('X')) > 105) == (i % 2 == 1)
        content.append(''.join(parts[:-1]))
    assert members == allowed
    assert int(doc.findtext('.//' + ns + 'MaxUnitID')) == max(map(int, ids))
    text = ''.join(content)
    assert '关于示例园区安全检查的公告' in text and '示例办公室2026年8月3日' in content[-1]
    assert ''.join(f'请于 {i} 日逐项核对 A4 纸 & 台账。' for i in range(1,33)) in text
    (root / 'pages.txt').write_text(str(len(pages)),encoding='utf-8')
    print('PASS unsigned OFD and proposed seal area, 2 actual font subsets, all glyphs, parity, closed resources,',len(pages),'pages')
