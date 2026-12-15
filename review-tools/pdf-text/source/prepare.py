"""Compose a private, one-page, no-window test around the original macOS export path."""
from pathlib import Path
from hashlib import sha256
import json
if not __debug__:raise SystemExit('assertions required')
sha=lambda b: sha256(b).hexdigest()
root=Path(__file__).resolve().parents[1]
pins={
 'src611/packaging/main.swift':'f385e9e2e713f931f927d9cf46c50fa1640db577d5ae21fe109cfaff55541515',
 'src611/packaging/NativeFiles.swift':'5ca5bc2c5e6307c79a9d343bd5932c34b0435b184ea1d5479bdbe04b096e52dc',
 'src611/dist/macos/LetterAssistant.html':'da24216c24ec820e08579573f74b8ad5d74c68d4a19637c9f57b0f3c9e203c72',
 'src611/src/project-editor.js':'173e2d3cd03a9560933220efb56d1d4ef6f2f7059ddf2e2087ef712ca4762bee',
 'src611/fonts/LetterFang.ttf':'f65fc45e6ac03f1bb846f5b11ddb2c6b5c5d4f3ccbeefe9e60eef11c5b58d39e',
 'src611/fonts/Song.ttf':'bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef',
 'inputs/example-1.json':'32e5b262fd5b5655269a23c3564b4a11f0e4bd161eb57596788f00684fc1c227',
}
for name,expected in pins.items():
 f=root/name
 assert not f.is_symlink() and f.resolve().is_relative_to(root) and sha(f.read_bytes())==expected,name
main=(root/'src611/packaging/main.swift').read_text()
native=(root/'src611/packaging/NativeFiles.swift').read_text()
origin={}
def take(label,src,first,last):
 lines=src.splitlines(keepends=True)
 text=''.join(lines[first-1:last])
 origin[label]={'lines':[first,last],'sha256':sha(text.encode())}
 return text
engine=take('main.swift:PDFAssembly',main,1,86)+take('NativeFiles.swift:NativeWriter',native,1,131)
methods=take('main.swift:awaitingPDF',main,367,367)+take('main.swift:webPDF,preparePDF,capturePage,savePDF,pdfReply',main,449,516)
assert methods.rstrip().endswith('}') and 'func archivePDF' not in methods
begin=main.index('                let dims=try await self.preparePDF()')
end=main.index('\n',main.index('                let sha=try await self.savePDF(target,bytes:bytes,expecting:before)',begin))
flow=take('main.swift:export core',main,main[:begin].count('\n')+1,main[:end].count('\n')+1)
assert flow.rstrip('\n')==main[begin:end]
point='                    try await assembly.append(page,at:index)\n'
extra='                    originalPages.append(page) // retain immutable Data after append, for comparison only\n'
assert flow.count(point)==1
observed=flow.replace(point,point+extra)
assert observed.replace(extra,'')==flow
template=(root/'source/Probe.swift').read_text()
for mark in ('/*ENGINE*/','/*METHODS*/','/*PIPELINE*/'):assert template.count(mark)==1
merged=template.replace('/*ENGINE*/',engine).replace('/*METHODS*/',methods).replace('/*PIPELINE*/',observed)
for unwanted in ('NSWindow(', 'NSAlert(', 'NSSavePanel(', 'openPanel(', 'activate(', 'window.print()', 'loadRequest(', 'URLSession.', 'NSWorkspace.', 'Process()'):
 assert unwanted not in merged,unwanted
(root/'tmp').mkdir(exist_ok=True)
(root/'tmp/Isolated.swift').write_text(merged)
(root/'tmp/provenance.json').write_text(json.dumps({'ref':'3b6aeb37dbd5dadf13ebaa0e7dff65bfb929f8f9','pinned':pins,'parts':origin,'onlyAddedInsideFlow':extra.strip(),'probe':sha(template.encode()),'composed':sha(merged.encode())},indent=2)+'\n')
print('Pinned sources verified',len(pins),'assembled',sha(merged.encode()))
