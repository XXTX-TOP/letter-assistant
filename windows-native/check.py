"""Cross-platform semantic comparison against the Node Office engine."""
from pathlib import Path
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
