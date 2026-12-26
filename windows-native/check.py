"""Cross-platform semantic comparison against the Node Office engine."""
from pathlib import Path
from verify_font import verify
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
            if case=='letter':
                assert 'BFWY/HN-2026-10-012' in text
                assert sum(n.endswith('.odttf') for n in native.namelist())==2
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
        cid=font.get_object()['/DescendantFonts'][0].get_object()
        verify(cid)
        assert cid['/FontDescriptor']['/FontFile2'].get_data()[:4]==b'\0\1\0\0'
    print(case,'PDF has searchable Chinese text and embedded glyphs')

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

# The four placements are red, blue, portrait JPEG, red again. Inspect
# the emitted relationships and painted PDF objects, not just file sizes.
def check_dispatch_photos(folder):
    blocks=json.loads((folder/'dispatch-photos.json').read_bytes())['blocks']
    captions=['甲图','乙图','丙图','丁图复核']
    assert [b['caption'] for b in blocks]==captions
    pdf=PdfReader(folder/'dispatch-photos.pdf',strict=True)
    assert len(pdf.pages)==5
    with zipfile.ZipFile(folder/'dispatch-photos.docx') as doc:
        root=ET.fromstring(doc.read('word/document.xml'))
        links={e.get('Id'):e.get('Target') for e in ET.fromstring(doc.read('word/_rels/document.xml.rels'))}
        drawings=root.findall('.//{*}inline')
        assert len(drawings)==4
        embed='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed'
        paras=root.findall('.//{*}p')
        photos=[i for i,p in enumerate(paras) if p.find('.//{*}inline') is not None]
        assert len(photos)==4
        ids=[]
        for i,(b,drawing) in enumerate(zip(blocks,drawings)):
            pos=photos[i]
            assert paras[pos].find('{*}pPr/{*}pageBreakBefore') is not None
            assert paras[pos].find('{*}pPr/{*}keepNext') is not None
            label=f'附图{i+1}{captions[i]}'
            assert ''.join(''.join(paras[pos+1].itertext()).split())==label
            photo=b['pics'][0]
            raw=base64.b64decode(photo['url'].split(',',1)[1],validate=True)
            link=links[drawing.find('.//{*}blip').get(embed)]
            assert doc.read('word/'+link)==raw,(i,link)
            extent=drawing.find('{*}extent')
            page=pdf.pages[i+1]
            assert label in ''.join(page.extract_text().split())
            ops=page.get_contents().operations
            key=f'/I{301+i}'
            assert [str(a[0]) for a,op in ops if op==b'Do']==[key]
            matrix,=[a for a,op in ops if op==b'cm']
            for units,points in zip(('cx','cy'),(matrix[0],matrix[3])):
                assert abs(int(extent.get(units))/12700-float(points))<0.001,(i,units)
            obj=page['/Resources']['/XObject'][key]
            ids.append(obj.indirect_reference.idnum)
            w,h=obj['/Width'],obj['/Height']
            assert (w,h)==(photo['w'],photo['h'])
            mid=3*((h//2)*w+w//2)
            rgb=obj.get_data()[mid:mid+3]
            assert len(rgb)==3 and rgb.index(max(rgb))==[0,2,1,0][i],(i,rgb)
        assert ids[0]==ids[3] and len(set(ids))==3,ids
    print('Four captions, DOCX originals, PDF placement sizes, colors and duplicate reuse checked')

check_dispatch_photos(folder)

def check_letter_photos(folder):
    source=json.loads((folder/'letter-photos-source.json').read_bytes())
    assert [b['caption'] for b in source['blocks']]==['甲图','乙图','丙图','丁图']
    source['blocks'][3]['caption']='丁图复核'
    assert json.loads((folder/'letter-photos.json').read_bytes())==source
    with zipfile.ZipFile(folder/'letter-photos.docx') as doc:
        root=ET.fromstring(doc.read('word/document.xml'))
        links={e.get('Id'):e.get('Target') for e in ET.fromstring(doc.read('word/_rels/document.xml.rels'))}
        paras=root.findall('.//{*}p')
        drawings=[(i,e) for i,p in enumerate(paras) for e in p.findall('.//{*}blip')]
        assert len(drawings)==5  # letter logo followed by four placements
        for (pos,image),block in zip(drawings[1:],source['blocks']):
            raw=base64.b64decode(block['pics'][0]['url'].split(',',1)[1],validate=True)
            assert doc.read('word/'+links[image.get(embed)])==raw
            assert ''.join(paras[pos+1].itertext())==block['caption']
    pdf=PdfReader(folder/'letter-photos.pdf',strict=True)
    placed=[]
    for page in pdf.pages:
        text=''.join(page.extract_text().split())
        for args,op in page.get_contents().operations:
            if op!=b'Do' or str(args[0])=='/I103':
                continue
            assert str(args[0])==f'/I{301+len(placed)}'
            label=source['blocks'][len(placed)]['caption']
            assert label in text
            placed.append(label)
    assert placed==[b['caption'] for b in source['blocks']]
    print('Letter: original bytes, four ordered images, edited captions and same-page PDF labels checked')

check_letter_photos(folder)

# A two-unit UTF-16 character must produce one CID, an intact ToUnicode
# mapping and exactly its original Song outline in the embedded font.
pdf=PdfReader(folder/'extended.pdf',strict=True)
assert len(pdf.pages)==1
full=''.join(pdf.pages[0].extract_text().split())
assert full=='甲爨乙', repr(full)
fonts=pdf.pages[0]['/Resources']['/Font']
assert len(fonts)==2
for ref in fonts.values():
    face=ref.get_object()
    cid=face['/DescendantFonts'][0].get_object()
    verify(cid)
    mapping=cid['/CIDToGIDMap'].get_data()
    assert len(mapping)<=6
    if 'Song' in str(cid['/BaseFont']):
        assert mapping==b'\0\0'+(17985).to_bytes(2,'big')
        assert b'<0001> <'+ '爨'.encode('utf-16-be').hex().upper().encode('ascii') + b'>' in face['/ToUnicode'].get_data()
print('Extended character search, compact CIDs and original glyph verified')
