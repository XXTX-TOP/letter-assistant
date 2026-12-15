from pathlib import Path
from zipfile import ZipFile
from xml.etree.ElementTree import fromstring
import argparse
w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
root=Path(__file__).resolve().parent.parent
parser=argparse.ArgumentParser()
parser.add_argument('--no-fonts',action='store_true')
parser.add_argument('--high-footer',action='store_true')
parser.add_argument('files',nargs='+')
args=parser.parse_args()
for fn in args.files:
    with ZipFile(fn) as z:
        assert z.testzip() is None
        for name in z.namelist():
            if name.endswith(('.rels','.xml')):
                x=fromstring(z.read(name))
                if name.endswith('.rels'):
                    assert all(r.get('TargetMode')!='External' for r in x)
        t=fromstring(z.read('word/document.xml'))
        assert '工作联系函' in ''.join(t.itertext())
        assert len(t.find('.//'+w+'tbl').findall('.//'+w+'tr')[0].findall(w+'tc'))==6
        assert z.read('word/media/image4.jpeg')==(root/'src/logo.jpg').read_bytes()
        sig=t.find(w+'body').findall(w+'p')[-1]
        assert sig.find(w+'pPr/'+w+'jc').get(w+'val')=='center'
        assert sig.find(w+'pPr/'+w+'keepLines') is not None
        assert len(list(sig.iter(w+'br')))>=1
        footer=z.read('word/footer1.xml')
        assert b' PAGE ' in footer and b' NUMPAGES ' in footer
        footer_xml=fromstring(footer)
        boxes=list(footer_xml.iter(w+'txbxContent'))
        assert len(boxes)==2
        frame='{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}'
        assert footer_xml.find('.//'+frame+'extent').get('cx')=='1901190'
        assert footer_xml.find('.//'+frame+'posOffset').text=='89535'
        for box in boxes:
            assert [i.text.strip().split()[0] for i in box.iter(w+'instrText')]==['PAGE','NUMPAGES']
        assert all(f.get(w+'ascii')=='Calibri' and f.get(w+'eastAsia')=='宋体' for f in footer_xml.iter(w+'rFonts'))
        assert all(n.get(w+'val')=='18' for n in footer_xml.iter(w+'sz'))
        assert t.find('.//'+w+'pgMar').get(w+'footer')==('992' if args.high_footer else '510')
        assert '宋体' in [r.get(w+'eastAsia') for r in t.iter(w+'rFonts')]
        assert sig.find('.//'+w+'rFonts').get(w+'eastAsia')=='仿宋_GB2312'
        if args.no_fonts:
            assert not any(n.startswith('word/fonts/') or n.endswith(('.odttf','.ttf','.ttc','.otf')) for n in z.namelist())
            assert 'word/fontTable.xml' not in z.namelist()
            assert 'word/_rels/fontTable.xml.rels' not in z.namelist()
            assert b'fontTable' not in z.read('word/_rels/document.xml.rels')
            settings=fromstring(z.read('word/settings.xml'))
            assert all(settings.find(w+tag) is None for tag in ('embedTrueTypeFonts','saveSubsetFonts'))
            print(fn,'OOXML names preserved without embedded fonts')
            continue
        table=fromstring(z.read('word/fontTable.xml'))
        table=[f for f in table if f.find(w+'embedRegular') is not None]
        assert len(table)==2
        assert table[0].get(w+'name') in ('仿宋_GB2312','Letter Fang')
        for i,f in enumerate(table):
            guid=f.find(w+'embedRegular').get(w+'fontKey').strip('{}').replace('-','')
            key=bytes.fromhex(guid)[::-1]
            data=bytearray(z.read('word/fonts/font%d.odttf'%(i+1)))
            for j in range(32):
                data[j]^=key[j%16]
            if i==0 and f.get(w+'name')=='仿宋_GB2312':
                from hashlib import sha256
                import json
                faces=json.loads((root/'src/faces.json').read_text(encoding='utf8'))
                assert sha256(data).hexdigest()==next(row['sha'] for row in faces if row['id']=='fang')
            elif i==1 and f.get(w+'name')=='宋体':
                assert data[:4]==bytes([0,1,0,0]) and b'SimSun'.decode().encode('utf-16-be') in data
            else:
                assert data==(root/'fonts'/('LetterFang.ttf','Song.ttf')[i]).read_bytes()
    print(fn,'OOXML and both complete font files verified')
