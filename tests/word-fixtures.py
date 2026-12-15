"""Make compressed and stored DOCX fixtures from neutral editor output. No user files."""
from io import BytesIO
from pathlib import Path
from posixpath import dirname, join, normpath
import sys
from xml.etree import ElementTree as xml
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED, ZipInfo

root = Path(sys.argv[1])
part = 'word/document.xml'
w = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'


def write(name, entries):
    class Stream(BytesIO):
        def seekable(self):
            return False

        def seek(self, *args):
            raise OSError('non-seekable')

    buf = Stream()
    with ZipFile(buf, 'w', ZIP_DEFLATED) as z:
        z.comment = b'z'*65535 if name=='ranges.docx' else b'test'
        for key, value in entries.items():
            if name=='ranges.docx' and key in (part, '[Content_Types].xml'):
                # Both members edited during template conversion have extra
                # fields and data descriptors. Keep a large image unopened.
                if key==part:
                    z.writestr('word/media/spare.jpeg',b'x'*(3*1024*1024),compress_type=ZIP_STORED)
                meta=ZipInfo(key)
                meta.extra=bytes.fromhex('fe ca 02 00 77 77')
                z.writestr(meta,value,compress_type=ZIP_DEFLATED)
            else:
                z.writestr(key, value)
    (root / name).write_bytes(buf.getvalue())


def make():
    with ZipFile(root / 'letter.docx') as doc:
        items = {n: doc.read(n) for n in doc.namelist()}
    # The sample intentionally reuses one image at three points. The
    # independent letterhead carries its own vector alternative.
    rels = {v.get('Id'): v.get('Target') for v in xml.fromstring(items['word/_rels/document.xml.rels'])}
    tree=xml.fromstring(items[part])
    draws=list(tree.iter(w+'drawing'))
    targets=[rels[v.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')]
             for v in tree.iter('{http://schemas.openxmlformats.org/drawingml/2006/main}blip')]
    assert len(draws)==len(targets)==4 and len(set(targets))==2 and len(set(targets[1:]))==1
    assert len({e.get('id') for e in tree.iter('{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}docPr')})==4
    assert len([k for k in items if k.endswith('.jpeg')])==2
    raw = items[part].decode()
    # Normal inline photos, one header alias, a cropped photo and a protected
    # signature. Keep the existing letterhead and reused drawing placements.
    import re
    import struct
    import zlib

    def png(width, height, rgb):
        def chunk(kind, data):
            return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
        return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',width,height,8,2,0,0,0))+
                chunk(b'IDAT',zlib.compress((b'\0'+bytes(rgb)*width)*height))+chunk(b'IEND',b''))

    single = re.findall(r'<w:drawing>.*?</w:drawing>',raw,re.S)[1]
    single = re.sub(r'cx="\d+" cy="\d+"','cx="1270000" cy="635000"',single)
    extra = {}
    paragraphs = ''
    relpath = 'word/_rels/document.xml.rels'
    links = items[relpath].decode()
    ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    for i, name in enumerate(['photo','shared','crop','seal','float'],100):
        key = 'rId'+str(i)
        drawing = re.sub(r' r:embed="[^"]+"',' r:embed="'+key+'"',single)
        drawing = re.sub(r' id="\d+"',' id="'+str(i)+'"',drawing)
        if name=='crop':
            drawing = drawing.replace('<a:stretch>', '<a:srcRect l="500"/><a:stretch>')
        if name=='seal':
            drawing = drawing.replace('函件插图','签章附图')
        if name=='float':
            drawing = re.sub(r'<wp:inline [^>]*>', '<wp:anchor simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
                             '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH>'
                             '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>',drawing)
            drawing = drawing.replace('<wp:docPr','<wp:wrapNone/><wp:docPr').replace('</wp:inline>','</wp:anchor>')
        paragraphs += '<w:p><w:r>'+drawing+'</w:r></w:p>'
        link = '<Relationship Id="'+key+'" Type="'+ns+'/image" Target="media/'+name+'.png"/>'
        links = links.replace('</Relationships>',link+'</Relationships>')
        extra['word/media/'+name+'.png'] = png(80,40,[i,70,10])
    links = links.replace('</Relationships>','<Relationship Id="rId105" Type="'+ns+'/header" Target="header1.xml"/></Relationships>')
    extra['[Content_Types].xml'] = items['[Content_Types].xml'].replace(b'</Types>',b'<Override PartName="/word/header1.xml" '
        b'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>')
    extra['word/header1.xml'] = '<w:hdr xmlns:w="'+w[1:-1]+'"><w:p><w:r><w:t>保留页眉</w:t></w:r></w:p></w:hdr>'
    extra['word/_rels/header1.xml.rels'] = ('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
        '<Relationship Id="rId1" Type="'+ns+'/image" Target="/word/media/shared.png"/></Relationships>')
    document = raw.replace('<w:body>','<w:body>'+paragraphs,1)
    document = re.sub(r'(<w:sectPr[^>]*>)',r'\1<w:headerReference w:type="default" r:id="rId105"/>',document,count=1)
    write('photos.docx',{**items, **extra, part:document, relpath:links})
    (root/'replacement.png').write_bytes(png(160,80,[20,60,190]))
    (root/'portrait.png').write_bytes(png(40,80,[20,60,190]))
    # Keep the real drawing, styles, footer and relationship part. Split text over three runs.
    p = '<w:p><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr>' \
        '<w:r><w:rPr><w:b/></w:rPr><w:t>第一段</w:t></w:r>' \
        '<w:r><w:rPr><w:rFonts w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr>' \
        '<w:t>需要检查,并核对 1.25 和 10:30，网址 https://example.org/中文?正文</w:t></w:r>' \
        '<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>结束。</w:t></w:r></w:p>'
    table = '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2500"/><w:gridCol w:w="2500"/></w:tblGrid>' \
        '<w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>表内,保留</w:t></w:r></w:p></w:tc>' \
        '<w:tc><w:p/></w:tc></w:tr>' \
        '<w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>' \
        '<w:tc><w:p><w:r><w:t>末格建议</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
    original = raw[:raw.index('</w:p>')+6]
    original += '<!-- <w:p/> --><w:p><w:r><w:t>例文</w:t></w:r></w:p>' + p + table
    original += '<w:p><w:r><w:t>第二段正文需要检查;这段内容仅作演示。</w:t></w:r></w:p>'
    original += '<w:p><w:r><w:t>附件：资料,保留</w:t></w:r></w:p>'
    original += '<w:p><w:hyperlink><w:r><w:t>引用,保留</w:t></w:r></w:hyperlink></w:p>'
    original += raw[raw.index('<w:sectPr>'):]
    # Alternate prefixes and data descriptors must work.
    original = original.replace('xmlns:w=', 'xmlns:x=').replace('<w:', '<x:').replace('</w:', '</x:').replace(' w:', ' x:')
    write('sample.docx', {**items, part: original})
    selection = '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>处理</w:t></w:r>' \
        '<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>处理</w:t></w:r><w:r><w:t>✅</w:t></w:r></w:p>'
    write('selection.docx',{**items,part:raw.replace('<w:body>','<w:body>'+selection,1)})
    write('compressed.docx', items)
    write('ranges.docx', items)
    write('blocked.docx', {**items, 'word/vbaProject.bin': b'test marker'})
    write('locked.docx', {**items, 'word/settings.xml': '<w:settings xmlns:w="'+w[1:-1]+'"><w:documentProtection w:enforcement="1"/></w:settings>'})
    write('invalid.docx', {**items, part: '<doc>'})
    write('declaration.docx', {**items, part: '<!DOCTYPE x><x/>'})
    write('oversize.docx', {**items, part: 'a'*(13*1024*1024)})
    write('unsafe-path.docx', {**items, '../test': b'marker'})
    rels = 'word/_rels/document.xml.rels'
    write('external.docx', {**items, rels: items[rels].replace(b'Target="media/', b'TargetMode="External" Target="https://example.org/images/')})
    # Corrupt a stored member explicitly. The application may compress XML.
    data=BytesIO()
    with ZipFile(data,'w',ZIP_STORED) as z:
        for name,body in items.items():
            z.writestr(name,body)
    broken=bytearray(data.getvalue())
    broken[broken.index(b'<w:body>')+3]=ord('B')
    (root/'crc.docx').write_bytes(broken)
    (root/'short.docx').write_bytes(broken[:100])
    # A large, flat, numbered list for the interactive editor.
    many=''.join('<w:p><w:r><w:t>检查第%d项，保存时核对内容。</w:t></w:r></w:p>'%i for i in range(2800))
    write('many.docx', {**items, part: raw[:raw.index('<w:body>')+8]+many+raw[raw.index('<w:sectPr>'):]})
    (root/'text.md').write_text('# 新函标题\n致：示例机构\n## 一、检查\n请核对现场记录。',encoding='utf-8')


def compare(before, after, changed=part):
    with ZipFile(root/before) as a, ZipFile(root/after) as b:
        assert not b.testzip()
        assert a.namelist()==b.namelist()
        assert [n for n in a.namelist() if a.read(n)!=b.read(n)]==[changed]
        assert a.comment==b.comment
        # Stronger than comparing uncompressed content. Include every original
        # local header, compressed stream and optional data descriptor as well.
        def blocks(z):
            names=sorted(z.infolist(), key=lambda i:i.header_offset)
            end=[i.header_offset for i in names][1:]+[z.start_dir]
            data=Path(z.filename).read_bytes()
            return {i.filename:data[i.header_offset:j] for i,j in zip(names,end) if i.filename!=changed}
        assert blocks(a)==blocks(b)
        for path in b.namelist():
            if not path.endswith('.rels'):
                continue
            for rel in xml.fromstring(b.read(path)):
                if rel.get('TargetMode')=='External':
                    continue
                target=normpath(join(dirname(dirname(path)),rel.get('Target'))).lstrip('/')
                assert target in b.namelist(),(path,target)
        return xml.fromstring(b.read(part))


def verify():
    compare('photos.docx','photo-only.docx','word/media/photo.png')
    with ZipFile(root/'photo-only.docx') as saved:
        assert saved.read('word/media/photo.png')==(root/'replacement.png').read_bytes()
    assert (root/'photos.docx').read_bytes()==(root/'photo-reverted.docx').read_bytes()
    doc = compare('selection.docx','selection-done.docx')
    p=next(p for p in doc.iter(w+'p') if '处理🌱' in ''.join(p.itertext()))
    runs=list(p.iter(w+'r'))
    assert ''.join(runs[0].itertext())==''
    assert ''.join(runs[1].itertext())=='处理' and runs[1].find('.//'+w+'u') is not None
    assert ''.join(runs[2].itertext())=='🌱'
    doc = compare('selection.docx','selection-partial.docx')
    p=next(p for p in doc.iter(w+'p') if '处理处理🌱' in ''.join(p.itertext()))
    runs=list(p.iter(w+'r'))
    assert [''.join(run.itertext()) for run in runs]==['处理','处理','🌱']
    assert runs[0].find('.//'+w+'b') is not None and runs[1].find('.//'+w+'u') is not None
    doc = compare('compressed.docx','date-only.docx')
    assert len(list(doc.iter(w+'drawing')))==4
    with ZipFile(root/'compressed.docx') as original:
        old=xml.fromstring(original.read(part))
        original_paras=list(old.iter(w+'p'))
        edited_paras=list(doc.iter(w+'p'))
        assert len(original_paras)==len(edited_paras)
        changes=[(a,b) for a,b in zip(original_paras,edited_paras) if xml.tostring(a)!=xml.tostring(b)]
        assert len(changes)==1
        a,b=changes[0]
        assert ''.join(a.itertext()).replace('21日','22日')==''.join(b.itertext())
        assert '2025年11月22日' in ''.join(b.itertext())
        assert [xml.tostring(r) for r in a.iter(w+'rPr')]==[xml.tostring(r) for r in b.iter(w+'rPr')]
    partial=compare('ranges.docx','ranges-revised.docx')
    assert '分段读取后的修订' in ''.join(partial.itertext())
    doc = compare('sample.docx','edited.docx')
    ps=list(doc.find(w+'body').findall(w+'p'))
    assert len(ps)==6
    assert ''.join(ps[2].itertext()).startswith('第一段需要检查，')
    assert '1.25 和 10:30' in ''.join(ps[2].itertext())
    assert 'https://example.org/中文?正文' in ''.join(ps[2].itertext())
    assert ps[2].find('.//'+w+'b') is not None
    assert ps[2].find('.//'+w+'u') is not None
    assert ps[2].find('.//'+w+'spacing').get(w+'line')=='520'
    props=ps[2].find(w+'pPr')
    assert [props.find(w+key).get(w+'val') for key in ('keepNext','keepLines','widowControl','jc')]==['0','0','1','both']
    assert [props.find(w+'spacing').get(w+key) for key in ('before','after')]==['0','0']
    assert ps[2].find('.//'+w+'rFonts').get(w+'eastAsia')=='仿宋_GB2312'
    assert '附件：资料,保留' in ''.join(ps[4].itertext()) and '引用,保留' in ''.join(ps[5].itertext())
    assert ''.join(ps[3].itertext()).startswith('第二段正文需要检查；')
    cells=list(doc.iter(w+'tc'))
    assert [x.text for x in cells[3].iter(w+'t')]==['末格更新 & <核实>🌱','下一行']
    assert len(list(cells[3].iter(w+'br')))==1 and len(list(doc.iter(w+'vMerge')))==2
    assert [''.join(c.itertext()) for c in cells[:3]]==['表内,保留','补充信息','']
    assert (root/'same.docx').read_bytes()==(root/'sample.docx').read_bytes()
    doc = compare('compressed.docx','letter-edited.docx')
    assert '修订后标题' in ''.join(doc.itertext())
    assert len(list(doc.iter(w+'drawing')))==4
    assert '补充问题' in ''.join(doc.itertext())


if __name__=='__main__':
    (make if sys.argv[2]=='make' else verify)()
