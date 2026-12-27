"""Inspect actual generated files, including internal relationships and lists."""
import json
import posixpath
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'skills/work-contact-letter/scripts'))
from verify import verify, verify_project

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
        if 'dispatch' in data or (data['kind'] == '通知' and data['title'] == '关于巡查的通知'):
            paragraphs = xml.findall(w+'body/'+w+'p')
            lines = [''.join(t.text or '' for t in p.iter(w+'t')) for p in paragraphs]
            red = data['layout'] == 'red'
            title = data['title']
            if 'dispatch' in data:
                q = data['dispatch']
                issue = q['prefix']+'〔'+(q['year'] or data['date'][:4])+'〕'+q['serial']+'号'
                authors = '　　'.join(filter(None, (data['issuer'], data['dept'])))
                title = authors+'关于印发《'+title+'》的通知'
                bookmark = paragraphs[1].find(w+'bookmarkStart')
                assert bookmark.get(w+'name') == 'LA_dispatchGeneratedFixedYear'
            else:
                issue = '国办发〔2025〕41号'
                assert data['number'] == issue
                assert paragraphs[1].find(w+'bookmarkStart').get(w+'name') == 'LA_noticeNumber'
            assert lines.count(issue) == 1 and lines[1] == issue
            assert lines[2 if red else 0] == title
            assert lines[3 if red else 2] == data['to'].rstrip('：:')+'：'
            props = paragraphs[1].find(w+'pPr')
            assert props.find(w+'jc').get(w+'val') == 'center'
            assert props.find(w+'keepNext') is not None
            assert (props.find(w+'pBdr') is not None) == red
        size = xml.find('.//'+w+'pgSz')
        original = data.get('request', {}).get('paper') == 'original'
        assert (size.get(w+'w'), size.get(w+'h')) == (('10320', '12940') if original else ('16838','11906') if data['kind']=='工程进度记录表' else ('11906', '16838'))
        if data.get('kind') == '印发通知':
            # Both the CLI ZIP and its independently parsed draft must agree.
            red = data['layout'] == 'red'
            paragraphs = xml.findall(w+'body/'+w+'p')
            visible = [''.join(t.text or '' for t in p.iter(w+'t')) for p in paragraphs]
            assert visible.count('示办〔2024〕2号') == 1
            issue = visible.index('示办〔2024〕2号')
            recipient = visible.index('示例单位：')
            title = ''.join(visible[2:recipient] if red else visible[:issue])
            assert title == ('示例项目服务中心' + ('' if red else '　　项目部') + '关于印发《示例管理办法》的通知')
            assert issue == (1 if red else recipient-1)
            if not red:
                # Keep both issuer and subject lines inside one Word title.
                rows = [[]]
                for node in paragraphs[0].iter():
                    if node.tag == w+'br':
                        rows.append([])
                    elif node.tag == w+'t':
                        rows[-1].append(node.text or '')
                assert [''.join(row) for row in rows] == ['示例项目服务中心　　项目部', '关于印发《示例管理办法》的通知']
            assert paragraphs[issue].find(w+'pPr/'+w+'jc').get(w+'val') == 'center'
            assert paragraphs[issue].find(w+'pPr/'+w+'keepNext') is not None
            assert (paragraphs[issue].find('.//'+w+'pBdr') is not None) == red
            assert ('（此件公开发布）' in visible) == data['dispatch']['note']
            assert len([n for n in xml.iter(w+'tag') if n.get(w+'val') == 'LA.gov.number']) == 1
            # The verifier must reject a changed issue even when all body fields remain intact.
            wrong = ET.fromstring(doc.read('word/document.xml'))
            wrong.findall(w+'body/'+w+'p')[issue].find('.//'+w+'t').text = '示办〔2024〕3号'
            try:
                verify_project(data, doc, wrong)
            except ValueError as exc:
                assert '发文字号' in str(exc)
            else:
                raise AssertionError('accepted an altered dispatch number')
            assert 'word/footer2.xml' in members and 'docProps/custom.xml' in members
            for index, side in enumerate(('right', 'left'), 1):
                footer = ET.fromstring(doc.read('word/footer%d.xml' % index))
                assert footer.find('.//'+w+'jc').get(w+'val') == side
                assert 'PAGE' in ''.join(footer.itertext())
            assert not any(n.startswith(('word/media/', 'word/fonts/')) for n in members)
        if data.get('handover', {}).get('edition') == 'group':
            assert data['kind'] == '工程整改进度汇报（集团版）'
            assert len(list(xml.iter(w+'pageBreakBefore'))) == 5
            assert len(list(xml.iter(w+'tblHeader'))) == 2
            tables = list(xml.iter(w+'tbl'))
            assert len(tables) == 2
            for t, n in zip(tables, (5, 2)):
                assert len(list(t.iter(w+'gridCol'))) == n
                assert t.find('.//'+w+'shd').get(w+'fill') == '38566E'
            assert len(list(tables[0].iter(w+'tr'))) == 5
            assert len([s for s in xml.iter(w+'shd') if s.get(w+'fill') == 'E7EFF5']) == 16
            assert xml.find('.//'+w+'rFonts').get(w+'eastAsia') == 'Noto Sans CJK SC'
            assert all(xml.find('.//'+w+s+'Reference') is not None for s in ('header', 'footer'))
            head = ET.fromstring(doc.read('word/header1.xml'))
            assert '整改进度' in ''.join(head.itertext())
            foot = ET.fromstring(doc.read('word/footer1.xml'))
            assert [s.text.split()[0] for s in foot.iter(w+'instrText')] == ['PAGE']
            assert foot.find('.//'+w+'jc').get(w+'val') == 'right'
            margins = xml.find('.//'+w+'pgMar')
            assert [margins.get(w+k) for k in ('top', 'bottom', 'left', 'right')] == ['879', '822', '935', '935']
            if data['handover']['department']:
                for target in ('截至12月31日', '81.0%', '三个点位需复测', '占5条的40.0%', '现场记录 0'):
                    altered = ET.fromstring(doc.read('word/document.xml'))
                    affected = [el for el in altered.iter(w+'t') if target in (el.text or '')]
                    assert len(affected) == 1, target
                    affected[0].text = affected[0].text.replace(target, '改写')
                    try:
                        verify_project(data, doc, altered)
                    except ValueError as exc:
                        assert '集团版' in str(exc)
                    else:
                        raise AssertionError('accepted modified group report: '+target)
                print('Group DOCX rejected modified date, rates, intercom result, share and issue text')
        elif 'handover' in data:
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
