"""Read-only checks for pinned offline measurements; no GUI, no network, no input mutation."""
import hashlib,json,re,sys
from pathlib import Path
if not __debug__:raise SystemExit('Assertions required')
here=Path(__file__).resolve().parent
H=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def get(n):return json.loads((here/n).read_text())
def check(path,expected):
 assert path.is_file() and not path.is_symlink() and H(path)==expected,path.name
expected=set()
for line in (here/'SHA256SUMS.txt').read_text().splitlines():
 digest,rel=line.split('  ',1)
 p=here/rel
 assert re.fullmatch('[a-f0-9]{64}',digest) and not Path(rel).is_absolute() and '..' not in Path(rel).parts
 assert p.resolve().is_relative_to(here) and rel not in expected
 check(p,digest);expected.add(rel)
print('Frozen items:',len(expected))
a=get('evidence/pdfkit.json');b=get('evidence/mapping.json');c=get('evidence/provenance.json')
assert a['input']==b['sample']==H(here/'inputs/example-1.json')==c['pinned']['inputs/example-1.json']
assert H(here/'source/Probe.swift')==c['probe'] and c['ref']=='3b6aeb37dbd5dadf13ebaa0e7dff65bfb929f8f9'
assert a['writerReceiptMatches'] and a['writerSHA']==a['written']['sha256'] and a['dims']==[1,595,842]
assert a['visibleWindows']==0 and not a['webViewAttached'] and a['nonPersistent'] and a['unexpectedRequests']==0
assert a['start']['sameBody'] and a['start']['hasTitle'] and a['start']['bodyInDOM'] and a['start']['orgInDOM']==2
assert a['web-page']['string']==a['written']['string'] and a['signals']==1
assert len(b['docx'])==2 and len(b['docx'][0]['parts'])==13 and b['docx'][0]['parts']==b['docx'][1]['parts']
assert all(b['unmergedAndSavedEqual'].values())
changes=[]
for loc,r in b['roles'].items():
 original=r['wordAndInput'];observed=r['observed']
 assert all(doc['paragraphs'][loc]==original for doc in b['docx'])
 actual=[]
 for i,(u,v) in enumerate(zip(original,observed),1):
  if u!=v:actual.append((i,u,v))
 assert actual==[(k['indexOneBased'],k['expected'],k['got']) for k in r['differences']]
 changes.extend(u for i,u,v in actual)
 if not actual: continue
 for stage in ('web-page','written'):
  assert original not in a[stage]['string'] and observed in a[stage]['string']
  q=a[stage]['matchBoundsPDFKit'];assert not q[original] and len(q[observed])==(2 if loc in ('table.issuer','signature') else 1)
 for k in r['differences']:
  m=b['maps'][k['font']]
  assert m['ToUnicode']==k['toUnicodeObject'] and m['entries'][k['got']]=={'fromByte':k['sourceByte'],'unicode':k['gotCode']}
assert changes==list('工心文户门心')
print('Reproduced evidence only. Error present in both stages. Positional differences:',len(changes))
if len(sys.argv)==2:
 binary=Path(sys.argv[1])
 for stage in ('web-page','written'):
  p=binary/(stage+'.pdf')
  check(p,a[stage]['sha256']);assert p.stat().st_size==a[stage]['bytes']
 print('Matched local two-stage PDF bytes:',a['writerSHA'])
else:
 print('Raw PDF files not requested. Offline report check only.')
