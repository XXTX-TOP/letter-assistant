"""Cross-platform semantic comparison against the Node Office engine."""
from pathlib import Path
from verify_font import verify
import json,sys,subprocess,tempfile,zipfile
from xml.etree import ElementTree as ET
here=Path(__file__).resolve().parent
root=here.parent
folder=root/'dist/windows-native'
for case in ('letter','daily','lift'):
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
            print(case, len(native.namelist()),'parts are byte-identical after extraction, including applicable media and fonts')
    from pypdf import PdfReader
    pdf=PdfReader(folder/(case+'.pdf'),strict=True)
    assert len(pdf.pages)==1,(case,len(pdf.pages))
    full=''.join(page.extract_text() for page in pdf.pages).replace('\n','').replace(' ','')
    for term in {'letter':['工作联系函','示例花园','复核并提供记录','第1页共1页'],'daily':['12208','1061','1%'],'lift':['1栋4台','测试人员','第一次维保','第二次维保']}[case]:
        assert term in full,(case,term,full[:180])
    for font in pdf.pages[0]['/Resources']['/Font'].values():
        cid=font.get_object()['/DescendantFonts'][0].get_object()
        verify(cid)
        assert cid['/FontDescriptor']['/FontFile2'].get_data()[:4]==b'\0\1\0\0'
    print(case,'PDF has searchable Chinese text and embedded glyphs')
