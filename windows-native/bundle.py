"""Generate a single Win32 resource table and the view-independent rules.
No browser, HTML, DOM, JIT, font installer or network service is needed.
"""
from pathlib import Path
import json
import os
import shutil
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
profile=os.environ.get("LA_FONT_PROFILE", "system")
if profile not in ("system","ofl-test"):
    raise ValueError("Unknown native font profile")
ofl=profile=="ofl-test"

root=Path(__file__).resolve().parent.parent
here=root/'windows-native'
src=root/'src'
out=root/'dist/windows-native'
out.mkdir(exist_ok=True,parents=True)
sys.path.insert(0, str(root/'packaging'))
import handbook
if ofl:
    # Regression-only profile. No system font is opened or included.
    from distribution_fonts import check_distribution, LICENSES
    check_distribution()
    import font_payload, font_metrics
    font_payload.build(out)
    font_metrics.build(out)
read=lambda f:f.read_text(encoding='utf-8')
source=(here/'prefix.js').read_text(encoding='utf-8')+'\n'
for part in ('layout','font-library','marks','letter','rectification','maintenance','request','daily','daily-ledger',
             'contract-text','contract','contract-print','resident','interview','assessment','forms','forms-layout','catalog',
             'project','template-preset','project-docx','register','docx','peer-state'):
    source+=read(src/(part+'.js'))+'\n'
source+=read(here/'peer.js')+'\n'+read(here/'model.js')
source=source.replace("'%%PRINT_RULES%%'",json.dumps(json.loads(read(src/'print-rules.json')),ensure_ascii=False,separators=(',',':')))
for key,value in {
    'NATIVE_OFL':ofl,
    'FACES':json.loads(read(src/'faces.json')),
    'ART':json.loads(read(src/'assets/brand-vectors.json')),
    'EXTRA':json.loads(read(src/'extra.json')),
    'FOOTER':read(src/'footer.xml'),
}.items():
    source=source.replace('%%'+key+'%%',json.dumps(value,ensure_ascii=False,separators=(',',':')))
assert '%%FACES%%' not in source and '%%PRINT_RULES%%' not in source
(out/'shared.js').write_text(source,encoding='utf-8')
version=json.loads(read(root/'.codex-plugin/plugin.json'))['version']
lan=os.environ.get('LA_LAN_PREVIEW')=='1'
product='工作联系函助手 · 协作版' if lan else '项目文书助手 · Windows 原生版'
numbers=version.replace('.',',')+',0'
if lan:
    version+='-lan.1'
(out/'version.h').write_text(f'#define LA_LAN_PREVIEW {int(lan)}\n#define LA_OFL_TEST {int(ofl)}\n#define LA_VERSION L"'+version+'"\n',encoding='utf-8')
# JS_Eval expects a terminator beyond the supplied length. Keep it inside
# the memory-mapped RCDATA instead of copying the source in every engine.
(out/'resource100.bin').write_bytes(source.encode('utf-8')+b'\0')
(out/'help.txt').write_bytes(handbook.windows())
resources={103:src/'logo.jpg',
 104:src/'assets/lift-paper.png',105:src/'assets/request-brand.jpg',106:src/'assets/record-brand.png',
 107:src/'assets/record-key.png',108:src/'assets/contract-service.jpg',109:src/'assets/contract-job.jpg',
 110:src/'assets/contract-watermark.jpg',113:out/'help.txt'}
if ofl:
    resources.update({101:out/'LetterFang.deflate',102:out/'Song.deflate',
                      111:out/'LetterFang.ttf.metrics',112:out/'Song.ttf.metrics'})
for i,path in resources.items():
    shutil.copyfile(path,out/('resource'+str(i)+'.bin'))
shutil.copyfile(root/'packaging/Letter.ico',out/'app.ico')
lines=['#pragma code_page(65001)',read(here/'peer.rc'),'1 ICON "app.ico"','1 24 "application.manifest"','100 RCDATA "resource100.bin"']
lines += [str(k)+' RCDATA "resource'+str(k)+'.bin"' for k in resources]
lines+=['1 VERSIONINFO','FILEVERSION '+numbers,'PRODUCTVERSION '+numbers,'FILEOS 0x40004','FILETYPE 1','BEGIN',
        ' BLOCK "StringFileInfo"',' BEGIN','  BLOCK "080404b0"','  BEGIN',
        '   VALUE "FileDescription", "'+product+'\\0"',
        '   VALUE "FileVersion", "'+version+'\\0"','   VALUE "ProductVersion", "'+version+'\\0"',
        '   VALUE "CompanyName", "熊世洁\\0"','  END',' END',' BLOCK "VarFileInfo"',' BEGIN',
        '  VALUE "Translation", 0x0804, 1200',' END','END']
(out/'native.rc').write_text('\n'.join(lines)+'\n',encoding='utf-8')
shutil.copyfile(here/'application.manifest',out/'application.manifest')
notes=[product+' '+version,'作者 熊世洁   xxtxtop@gmail.com','']
notes += ["Letter Assistant",read(root/"LICENSE")]
for f in (LICENSES if ofl else ()):
    notes += [f,read(root/'fonts'/f)]
for folder in ('qjs','miniz'):
    path=out/folder/'LICENSE'
    if path.exists():notes += [folder,read(path)]
(out/'Licenses.txt').write_text('\n'.join(notes),encoding='utf-8-sig')
