"""Check the compiled store editor and one synthetic custom-logo Word export."""
import base64
import io
import json
from pathlib import Path
import re
import subprocess
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'packaging'))
import store_assets

path=Path(sys.argv[1]) if len(sys.argv)>1 else root/'dist/mac-store/LetterAssistant.html'
html=path.read_text(encoding='utf-8')
store_assets.verify(html)
try:
    store_assets.verify(html.replace('connect-src letterfont: letterfile:;', 'connect-src https:;', 1))
except ValueError as exc:
    assert 'content security policy' in str(exc)
else:
    raise AssertionError('External connections allowed by the store editor')
assert '工作联系函助手' in html and 'xxtxtop@gmail.com' in html
assert 'id="upload-' in html and '自定义页眉标识' in html
# The two fresh imports (text and DOCX) must inherit the Store font policy.
importer=html[html.index('const wordLetter='):html.index('const wordReview=')]
assert importer.count('embed:letterTools.embedDefault') == 2 and 'embed:true' not in importer
# The only large Base64 data permitted in either script is the pinned subset
# engine and character coverage data. Neither is an image or font file.
program=(root/'src/vendor/harfbuzz-subset.wasm').read_bytes()
coverage=json.loads((root/'src/extra.json').read_text())['masks']
chunks=re.findall(r'[A-Za-z0-9+/]{300,}={0,2}',html)
assert sorted(chunks)==sorted([base64.b64encode(program).decode(),coverage,coverage])
# Exercise the pure document model and worker serialized into this exact HTML.
# No editor UI or customer source runs here.
png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
js=r"""
const vm=require('node:vm'),assert=require('node:assert/strict');
const page=require('node:fs').readFileSync(process.argv[1],'utf8');
const scripts=[...page.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
for(const [,attributes,script] of scripts)if(!attributes.includes('application/octet-stream'))new vm.Script(script);
const main=scripts.find(([,,s])=>s.includes('const projectDocs=')&&s.includes('const northLayout='))[2];
const worker=scripts.find(([,a])=>a.includes('id="exportWorkerSource"'))[2];
const prefix=main.slice(main.indexOf('const northLayout='),main.indexOf('const $=id=>'));
const context={TextEncoder,TextDecoder,Blob,atob,btoa,packagedOfficeFonts:false};
const {docs,defaults}=vm.runInNewContext(prefix+'\n;({docs:projectDocs,defaults})',{...context});
assert.equal(defaults().org+defaults().to+defaults().branch,'');
assert.equal(docs.blank('户内整改日报').daily.project,'');
const d=docs.blank('对外通知');
assert.equal(d.issuer+d.dept,'');
assert.equal(d.noticeLogos.left,'none');assert.equal(d.noticeLogos.right,'none');
Object.assign(d,{title:'合成通知',body:'合成样本文字保持原样',issuer:'模拟服务部'});
assert(!docs.prepare(d).m.header);
d.noticeLogos.right={url:'data:image/png;base64,'+process.argv[2],w:1,h:1};
const before=JSON.stringify(d),m=docs.prepare(d).m;
assert.equal(JSON.stringify(d),before);
assert.equal(m.header.marks.length,1);assert.equal(m.header.marks[0].source,'custom');
const writer=vm.runInNewContext(worker+'\nstart()',{...context,self:{}});
writer(m).then(async blob=>process.stdout.write(Buffer.from(await blob.arrayBuffer())))
 .catch(e=>{console.error(e);process.exitCode=1});
"""
data=subprocess.check_output(['node','-e',js,str(path),png])
with ZipFile(io.BytesIO(data)) as z:
    assert z.testzip() is None
    media=[n for n in z.namelist() if n.startswith('word/media/')]
    assert len(media)==1 and z.read(media[0])==base64.b64decode(png)
    assert not any(n.startswith('word/fonts/') for n in z.namelist())
    for name in z.namelist():
        if name.endswith(('.xml','.rels')):
            text=z.read(name).decode()
            ET.fromstring(text)
            assert not any(t in text for t in store_assets.FORBIDDEN)
    assert '合成样本文字保持原样' in z.read('word/document.xml').decode()
    assert '自定义页眉标识' in z.read('word/header1.xml').decode()
print('Verified compiled store sources, blank identities, asset inventory and one custom PNG notice export.')
