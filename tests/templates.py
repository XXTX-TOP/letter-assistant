"""Read only explicitly supplied reference files locally. Never print their names or text."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
BOXES = {
    'spring': (11900, 16840, 1247, 1247, 851, 816, 720, 799, 1),
    'august': (11906, 16838, 1247, 1247, 851, 709, 851, 992, 2),
    'november': (11906, 16838, 1417, 1531, 851, 709, 851, 510, 2),
}
GRID = [1199,3196,990,1278,993,1700]


def box(root):
    section = root.find('.//'+W+'sectPr')
    size, margin = section.find(W+'pgSz'), section.find(W+'pgMar')
    table = root.find('.//'+W+'tbl')
    assert [int(c.get(W+'w')) for c in table.find(W+'tblGrid')] == GRID
    return (int(size.get(W+'w')),int(size.get(W+'h')),
            *(int(margin.get(W+k)) for k in ('left','right','top','bottom','header','footer')),
            len(table.findall(W+'tr')))


def profile(path):
    with ZipFile(path) as z:
        root = ET.fromstring(z.read('word/document.xml'))
        shape = box(root)
        template = next((key for key,val in BOXES.items() if val==shape), None)
        assert template, 'Unknown page box '+str(shape)
        paragraphs=[''.join(t.text or '' for t in p.iter(W+'t')).strip()
                    for p in root.find(W+'body').findall(W+'p')]
        paragraphs=[x for x in paragraphs if x]
        start=next(i for i,x in enumerate(paragraphs) if '主题' in x[:5])+2
        sizes=[len(x) for x in paragraphs[start:]]
        media=[p.file_size for p in z.infolist() if p.filename.startswith('word/media/') and p.file_size]
        return template, sizes, len(root.find(W+'body').findall(W+'tbl'))-1, sum(media)


def check(template, lengths, points, media):
    # Substitute neutral content for each measured paragraph before the engine receives it.
    body=['第'+str(i+1)+'项'+('核查资料'*((n+3)//4))[:max(1,n-3)] for i,n in enumerate(lengths)]
    subject='关于进一步加强项目公共区域设施设备运行维护管理工作及开展现场检查的通知'
    data=dict(template=template,to='示例单位',subject=subject,body='\n'.join(body),
              date='2026-12-13',seq='7',closing='特此函达。',embed=False,
              blocks=[dict(problem='问题示例',advice='意见示例') for _ in range(points)])
    with TemporaryDirectory() as tmp:
        subprocess.run(['node', ROOT/'src/engine.cjs',tmp],input=json.dumps(data),text=True,check=True,
                       stdout=subprocess.DEVNULL)
        with ZipFile(Path(tmp)/'letter.docx') as z:
            assert z.testzip() is None and all(not n.endswith('odttf') for n in z.namelist())
            root=ET.fromstring(z.read('word/document.xml'))
            assert box(root)==BOXES[template]
            assert len(root.find(W+'body').findall(W+'tbl'))==1+points
            ps=root.find(W+'body').findall(W+'p')
            text=[''.join(p.itertext()) for p in ps]
            assert text[3]=='主题：'+subject and ps[3].find('.//'+W+'br') is not None
            assert text[5:5+len(body)]==body
            assert ps[2].find(W+'pPr/'+W+'tabs') is not None
            assert len(list(ps[2].iter(W+'tab')))==4
            assert ps[-1].find(W+'pPr/'+W+'keepLines') is not None
            assert ps[-1].find(W+'pPr/'+W+'jc').get(W+'val')=='center'
            assert len(list(ps[-1].iter(W+'br')))==2
            assert ps[5].find(W+'pPr/'+W+'spacing').get(W+'line')=='520'
            assert ps[5].find(W+'pPr/'+W+'ind').get(W+'firstLine')=='560'
            assert ps[5].find('.//'+W+'sz').get(W+'val')=='28'
            assert ps[5].find('.//'+W+'rFonts').get(W+'eastAsia')=='仿宋_GB2312'
            assert z.read('word/media/image4.jpeg')==(ROOT/'src/logo.jpg').read_bytes()
            assert b' NUMPAGES ' in z.read('word/footer1.xml')
    print(template,len(body),'paragraphs',points,'issue tables',media,'reference media bytes · OK')


if __name__=='__main__':
    for name,digest in [('src/footer.xml','7097559951c978a124b0bf5d4da7df816fff6d1fcc64d16123e020278e388ebc'),
                        ('src/logo.jpg','f096dc16457033158944c5273b18d36364ec569a3075b1095d595bb82885c8ef'),
                        ('fonts/LetterFang.ttf','f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e'),
                        ('fonts/Song.ttf','bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef')]:
        assert hashlib.sha256((ROOT/name).read_bytes()).hexdigest()==digest, name
    if sys.argv[1:]:
        for path in sys.argv[1:]:
            check(*profile(path))
    else:
        for template,n,count in [('spring',29,0),('spring',15,0),('august',10,0),('november',19,0),('spring',6,3)]:
            check(template,[20,80,50]+[16]*(n-3),count,0)
