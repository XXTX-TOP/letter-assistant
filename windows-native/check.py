"""Cross-platform semantic comparison against the Node Office engine."""
from pathlib import Path
from verify_font import verify_pdf_font, ofl
import base64,json,sys,subprocess,tempfile,zipfile
from xml.etree import ElementTree as ET
here=Path(__file__).resolve().parent
root=here.parent
folder=root/'dist/windows-native'
for case in ('letter','daily','lift','notice'):
    draft=(folder/(case+'.json')).read_bytes()
    with tempfile.TemporaryDirectory() as dest:
        script="const d=JSON.parse(require('fs').readFileSync(0,'utf8'));require('./src/engine.cjs').render(d,process.argv[1],{portable:true}).catch(e=>{console.error(e.message);process.exitCode=1})"
        subprocess.run(['node','-e',script,dest],input=draft,cwd=root,check=True)
        with zipfile.ZipFile(folder/(case+'.docx')) as native,zipfile.ZipFile(Path(dest)/'letter.docx') as baseline:
            assert not native.testzip()
            assert sorted(native.namelist())==sorted(baseline.namelist())
            for part in native.namelist():
                assert native.read(part)==baseline.read(part),(case,part)
            doc=ET.fromstring(native.read('word/document.xml'))
            text=''.join(doc.itertext())
            expected_faces=2 if ofl and case=='letter' else 0
            assert sum(n.endswith('.odttf') for n in native.namelist())==expected_faces
            assert bool(json.loads(draft)['embed'])==bool(expected_faces)
            assert ('word/fontTable.xml' in native.namelist())==bool(expected_faces)
            if case=='letter':
                assert 'BFWY/HN-2026-10-012' in text
            if case=='daily':
                assert '12208' in text and '1%' in text and '1061' in text
            if case=='lift':
                assert '第一次维保' in text and '第二次维保' in text
                assert text.index('14日')<text.index('28日')
                assert any(name.endswith('.svg') for name in native.namelist())
            if case=='notice':
                marks=json.loads(draft)['noticeLogos']
                header=ET.fromstring(native.read('word/header1.xml'))
                wp='{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}'
                anchors=list(header.iter(wp+'anchor'))
                assert [a.find(wp+'positionH/'+wp+'align').text for a in anchors]==['left','right']
                assert '会议内容记录' not in ''.join(header.itertext())
                for i,side in enumerate(('left','right'),1):
                    png=base64.b64decode(marks[side]['url'].split(',',1)[1],validate=True)
                    assert native.read(f'word/media/image{i}.png')==png
                assert not any(name.endswith('.svg') for name in native.namelist())
            print(case, len(native.namelist()),'parts are byte-identical after extraction, including applicable media and fonts')
    from pypdf import PdfReader
    pdf=PdfReader(folder/(case+'.pdf'),strict=True)
    if case=='notice':
        assert len(pdf.pages)>=2
        for page in pdf.pages:
            assert set(page['/Resources']['/XObject'])=={'/I201','/I202'}
            stream=page.get_contents().get_data()
            assert stream.count(b'/I201 Do')==stream.count(b'/I202 Do')==1
    else:
        assert len(pdf.pages)==1,(case,len(pdf.pages))
    full=''.join(page.extract_text() for page in pdf.pages).replace('\n','').replace(' ','')
    for term in {'letter':['工作联系函','示例花园','复核并提供记录','第1页共1页'],'daily':['12208','1061','1%'],'lift':['1栋4台','测试人员','第一次维保','第二次维保'],'notice':['整改通知书','合成检查记录','按记录复核']}[case]:
        assert term in full,(case,term,full[:180])
    for font in pdf.pages[0]['/Resources']['/Font'].values():
        verify_pdf_font(font.get_object())
    print(case,'searchable PDF verified, OFL test',ofl)

# Resolve each default header picture through the header's own relationship
# table. Built-in marks must keep their PNG fallback and matching vector.
with zipfile.ZipFile(folder/'notice-default.docx') as native:
    hdr=ET.fromstring(native.read('word/header1.xml'))
    links={item.get('Id'):item.get('Target') for item in ET.fromstring(native.read('word/_rels/header1.xml.rels'))}
    embed='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed'
    art=json.loads((root/'src/assets/brand-vectors.json').read_text(encoding='utf-8'))
    pairs=list(hdr.iterfind('.//{*}anchor'))
    assert len(pairs)==2
    for part,(side,png,vector) in zip(pairs,[('left','record-brand.png','gold'),('right','record-key.png','seal')]):
        assert part.find('{*}positionH/{*}align').text==side
        for tag,expected in [('blip',(root/'src/assets'/png).read_bytes()),('svgBlip',art[vector].encode())]:
            path=links[part.find('.//{*}'+tag).get(embed)]
            assert native.read('word/'+path)==expected
    print('Default notice marks match the two approved PNGs and SVGs by side')

# A two-unit UTF-16 character must produce one CID, an intact ToUnicode
# mapping and exactly its original Song outline in the embedded font.
pdf=PdfReader(folder/'extended.pdf',strict=True)
assert len(pdf.pages)==1
full=''.join(pdf.pages[0].extract_text().split())
assert full==('甲爨乙' if ofl else '甲中乙'), repr(full)
fonts=pdf.pages[0]['/Resources']['/Font']
assert len(fonts)==(2 if ofl else 1)
for ref in fonts.values():
    face=ref.get_object()
    cid=face['/DescendantFonts'][0].get_object()
    verify_pdf_font(face)
    if not ofl:
        assert b'<4E2D> <4E2D>' in face['/ToUnicode'].get_data()
        continue
    mapping=cid['/CIDToGIDMap'].get_data()
    assert len(mapping)<=6
    if 'Song' in str(cid['/BaseFont']):
        assert mapping==b'\0\0'+(17985).to_bytes(2,'big')
        assert b'<0001> <'+ '爨'.encode('utf-16-be').hex().upper().encode('ascii') + b'>' in face['/ToUnicode'].get_data()
print('Extended glyph and outline verified' if ofl else 'CJK text mapping verified without embedded fonts')
