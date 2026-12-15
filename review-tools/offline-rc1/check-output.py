"""One synthetic letter only. Reads previously exported files, never rewrites them."""
from pathlib import Path as P
import json,zipfile,base64,hashlib,uuid,sys
from xml.etree import ElementTree as ET
if not __debug__: raise SystemExit('Assertions required')
H=lambda b:hashlib.sha256(b).hexdigest()
root=P('proof-files')
d=json.loads(P('input/four.json').read_text())
assert H(P('input/four.json').read_bytes())=='8f3028c7b7573ea4b07431dca46b0233822ba309e15dc0d6c472288540cf8d09'
assert d==json.loads((root/'from-ui.json').read_text())
ui=json.loads((root/'ui-proof.json').read_text())
assert not ui['errors'] and not ui['external']
for name,h in ui['download']:assert H((root/name).read_bytes())==h
z=zipfile.ZipFile(root/'from-ui.docx')
assert z.testzip() is None and len(z.namelist())==len(set(z.namelist()))
nodes={p:ET.fromstring(z.read(p)) for p in z.namelist() if p.endswith(('.rels','.xml'))}
assert not any(x.get('TargetMode')=='External' for n,k in nodes.items() if n.endswith('.rels') for x in k)
assert not any(n.startswith('word/header') for n in z.namelist())
from ast import literal_eval, parse, Assign
policy=P('packaging/store_assets.py').read_bytes()
assert H(policy)=='92134ac7f785f67d5edd53b2130b5e62d21eaa0cde367fdb96fb6e93f998b1f0'
(terms,)=[literal_eval(i.value) for i in parse(policy).body if isinstance(i,Assign) and getattr(i.targets[0],'id',None)=='FORBIDDEN']
for n in nodes:
 assert not any(s in z.read(n).decode() for s in terms[:5]+(terms[7],))
w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
r='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
a='{http://schemas.openxmlformats.org/drawingml/2006/main}'
doc=nodes['word/document.xml']
fields=''.join(x.text or '' for x in doc.iter(w+'t'))
for v in (d['subject'],d['to'],d['org'],d['branch'],d['closing'],*d['body'].splitlines()):assert v in fields
rels=lambda n:{a.get('Id'):'word/'+a.get('Target') for a in nodes['word/_rels/'+n+'.xml.rels']}
caption=[b['caption'] for b in d['blocks']]
pics=[H(base64.b64decode(b['pics'][0]['url'].split(',',1)[1],validate=True)) for b in d['blocks']]
assert len(set(pics))==4
actual=[]
for e in doc.iter():
 if e.tag==a+'blip':actual.append(H(z.read(rels('document')[e.get(r+'embed')])))
 if e.tag==w+'t' and e.text in caption:actual.append(e.text)
assert actual==[x for pair in zip(pics,caption) for x in pair]
assert len([f for f in z.namelist() if f.startswith('word/media/')])==4
fonts={}
for f in nodes['word/fontTable.xml']:
 for ref in f.findall(w+'embedRegular'):
  key=uuid.UUID(ref.get(w+'fontKey')).bytes[::-1]
  data=bytearray(z.read(rels('fontTable')[ref.get(r+'id')]))
  for i in range(32):data[i]^=key[i%16]
  fonts[f.get(w+'name')]=H(data)
assert fonts=={'Letter Fang':'f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e','Letter Song':'bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef'}
assert len([n for n in z.namelist() if n.endswith('.odttf')])==2
print(json.dumps(dict(sourceHTML=ui['htmlSHA256'],output=ui['download'],draftExactFields=len(d),bodyLines=len(d['body'].splitlines()),docxZIPMembers=len(z.namelist()),xmlParts=len(nodes),embeddedFullSHA256=fonts,mediaCaptionPairs=actual,externalRelationships=0,headerParts=0,confirmedInOffice=False),ensure_ascii=False,indent=2))
