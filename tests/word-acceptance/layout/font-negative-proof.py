from pathlib import Path
from zipfile import ZipFile
from io import BytesIO
import sys,json
from hashlib import sha256
f=Path(__file__).resolve().parents[1]/'public-check'/'font_check'
sys.path.insert(0,str(f.resolve()))
import audit
if not __debug__:
    raise SystemExit('Run with Python assertions enabled')
root=Path(sys.argv[1])
inputs=tuple(root/k for k in ('original','negative'))
for folder in inputs:
    files=(folder/'SHA256SUMS.txt').read_text().splitlines()
    for line in files:
        digest,name=line.split("  ",1)
        p=folder/name
        assert folder.resolve() in p.resolve().parents and not p.is_symlink()
        assert sha256(p.read_bytes()).hexdigest()==digest
expected=json.loads((inputs[1]/'font-negative.json').read_text())
original=(inputs[0]/'original.docx').read_bytes()
with ZipFile(inputs[1]/'negative.zip') as z:
    assert z.getinfo('negative.docx.sample').file_size<=64*1024**2
    negative=z.read('negative.docx.sample')
assert sha256(original).hexdigest()==expected['original'] and sha256(negative).hexdigest()==expected['sample']
with ZipFile(BytesIO(original)) as a, ZipFile(BytesIO(negative)) as b:
    assert sorted(a.namelist())==sorted(b.namelist())
    assert [n for n in a.namelist() if a.read(n)!=b.read(n)]==['word/fontTable.xml']
result=audit.inspect(negative,json.loads((f/'song.json').read_text()))
assert result['originalVerified'] is False and result['status']=='invalid'
assert 'font.familyMismatch' in result['issues']
assert all('font.familyMismatch' in result['roles'][role]['issues'] for role in ('title','body','footer'))
table=result['fontTable']['entries']
r=next(entry for entry in table if entry['name']==expected['claim'])['faces']['regular']
assert r['sha256']==expected['innerSha']
assert r['families']+r['postScript']==expected['actual']
assert not result['hostVerified'] and result['wordPages'] is result['wpsPages'] is None
print(json.dumps(result,ensure_ascii=False,indent=2))
