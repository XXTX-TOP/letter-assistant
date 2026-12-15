"""Build the neutral editor in a fresh directory, without processing user-supplied files."""
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import neutral_assets as assets
from native import ROOT, VERSION, checked, cut, replace

GUIDE = [
    ['工作联系函助手 · 内部测试', '本版本独立保存草稿，未连接正式版的台账、字体目录或更新。先备份原稿，在副本上试用。',
     '选择文书后按栏目填写。填写单位、文号和落款，检查右侧预览，再导出 Word。'],
    ['原稿与表头', '导入 Word 后，在原稿模式下选中要改的内容并另存副本。转为填写表会重新排版，原文件保持不变。',
     '新建文书没有预置企业图案。通知、公告等支持自定义页眉的模板可选择本地图片。旧稿引用的内置标识需重新选择，空白处不代表已还原。'],
    ['字体与核对', '默认只写入字体名称。每台电脑的可用字体可能不同。需要嵌入时，请通过字体面板导入有使用权且允许嵌入的字体。',
     '预览和收件人设备可能使用替代字体，请核对换行和落款。建议另存 PDF 供打印。'],
    ['更新日志', 'v' + VERSION + ' · 保留带图草稿与台账复核。隔离测试版资料，去除随包字库和企业标识。'],
    ['版权声明','作者　熊世洁  xxtxtop@gmail.com','应用许可和第三方声明随编辑器一同提供。']
]
EXCLUDE = {'peer.js','peer-media.js','peer-state.js','peer.css','mac-vault.js','handbook.json'}
VENDOR = {'harfbuzz-subset.wasm','inflate.js','sha256.min.js','sha256-LICENSE.txt',
          'fflate-LICENSE.txt','harfbuzzjs-LICENSE.txt','harfbuzz-LICENSE.txt'}


def include(name):
    path = Path(name)
    if path.parent == Path('src/vendor'):
        return path.name in VENDOR
    return (path.parent == Path('src') and path.name not in EXCLUDE
            and (path.suffix in ('.css','.html','.js','.json','.xml') or path.name == 'workspace-icons.svg'))


def adjust(name, text):
    if name == 'preflight.js':
        text = cut(text, '  const q=d.sheet,unit=', "   add('署名和正文涉及不同项目")
        text = replace(text, "   add('署名和正文涉及不同项目", """  const q=d.sheet;
  const project=letterTools.projectKey(d.request?.project||d.daily?.project||d.projectName);
  const issuer=letterTools.projectKey(q?.issuer||d.issuer||d.org);
  if(project&&issuer&&/(?:客户|物业)服务中心$/.test(issuer)&&!issuer.includes(project)){
   add('署名和正文涉及不同项目""")
    if name == 'notice-brand.js':
        text = replace(text, "const guard=()=>window.letterPeers?.guard('请先结束同网协作，再导入自定义标识。');",
                       "const guard=()=>false;")
    if name == 'personal-fonts.js':
        text = cut(text, '   if(window.webkit?.messageHandlers?.saveFile){', '   if(!list.every(has))try{')
        text = replace(text, "indexedDB.open('LetterAssistant.fonts.1'", "indexedDB.open('LetterAssistant.rc2.fonts.1'")
        text = replace(text, 'const native=new Set(),stored=', 'const stored=')
        text = replace(text, 'native.has(row.sha)||')
        text = replace(text, "  if(!raw&&native.has(row.sha))raw=await fontBytes(row.sha); // verified by the native handler\n")
        text = cut(text, '  if(!unpacked&&native.has(row.sha)', '  return data(row);')
        text = replace(text,'    if(!native.has(sha)){','    {')
    if name == 'song.js':
        text = cut(text,'async function fontBytes(name){', 'async function loadSong(){')
    if name == 'mac-workspace.js':
        if text.count(",'peerButton'") != 3:
            raise ValueError('Inspect native toolbar')
        text = text.replace(",'peerButton'",'')
    if name == 'editor.js':
        text = replace(text,'||!d.sync||!d.embed||','||!d.sync||d.embed!==officeFaces.embedDefault||')
    if name == 'header.html':
        text = replace(text,'<body>', '<body data-channel="internal-rc2">')
        text = replace(text,'%%BUNDLED_FONTS%%','false')
        text = replace(text,'%%BASE_FONTS%%')
    if name.endswith('.js') or name.endswith('.html'):
        text = assets.source(name,text)
    return text


def builder(text):
    text = cut(text, 'from distribution_fonts import', 'root=Path(__file__)')
    text = replace(text, "('peer-state.js','peer-media.js','peer.js','mac-vault.js','mac-workspace.js')", "('mac-workspace.js',)")
    text = cut(text, 'version=json.loads(', "html=html.replace('%%VERSION%%',version)")
    text = replace(text, "html=html.replace('%%VERSION%%',version)",
                   "version=" + repr(VERSION) + "\nhtml=html.replace('%%GUIDE_DATA%%'," +
                   repr(json.dumps(GUIDE, ensure_ascii=True)) + ")\nhtml=html.replace('%%VERSION%%',version)")
    text = replace(text, '''worker="'use strict';\\n"+''', '''worker="'use strict';\\nconst packagedOfficeFonts=false;\\n"+''')
    text = cut(text, "art=json.loads((src/'assets/", '# The first style block')
    text = replace(text, "('mac-workspace.css','peer.css')","('mac-workspace.css',)")
    text = replace(text, "    html=html.replace('font-src data:;', 'font-src letterfont:;')\n")
    text = replace(text, "    assert all('letterfont://local/'+key in html for key in ('Song','LetterFang'))\n")
    text = replace(text, r"notices+='\n'.join((root/'fonts'/n).read_text(encoding='utf-8') for n in LICENSES)")
    return text


def validate(html):
    assets.verify(html)
    for key in ['data-channel="internal-rc2"', VERSION, 'LetterAssistant.rc2.fonts.1', 'letter.rc2.photo-drafts.1',
                'letter.rc2.wordTemplates', 'id="songFile"', 'id="importWord"', "d.embed!==officeFaces.embedDefault",
                'id="saveWord"', '自定义页眉标识','wordOutput.confirmFonts(m)', 'const packagedOfficeFonts=false;']:
        if key not in html:
            raise ValueError('Missing candidate capability ' + key)
    for key in ('data:font/ttf;base64,','data:font/otf;base64,','Fonts.noindex','fontBytes(','letterfont://local/catalog',
                'LetterAssistant.fonts.1','allowFallback',"'bfwy.",'letter.store.', 'peerButton', 'font-src letterfont:',
                '1.6.12-rc.1','<script src=', 'id="art-'):
        if key in html:
            raise ValueError('Unexpected candidate feature '+key)
    # Footer fields are intentionally substituted by each DOCX writer at export time.
    unknown = set(re.findall(r'%%[A-Z_]+%%',html)) - {'%%FIELDS%%'}
    if html.count("footerXml.split('%%FIELDS%%').join(footer)") != 2:
        raise ValueError('Missing runtime footer substitutions')
    if unknown:
        raise ValueError('Unexpanded resources ' + str(unknown))


def build(files, dest):
    dest.mkdir()
    (dest/'src/vendor').mkdir(parents=True)
    (dest/'LICENSE').write_bytes(checked(files,'LICENSE'))
    names = sorted(name for name in files if include(name))
    for name in names:
        (dest/name).write_bytes(checked(files,name))
    delta = ROOT / 'packaging/rc2/fonts.patch'
    env = {k:v for k,v in os.environ.items() if not k.startswith('GIT_')}
    env.update(GIT_CEILING_DIRECTORIES=str(dest.parent), GIT_NO_LAZY_FETCH='1', GIT_ALLOW_PROTOCOL='file')
    sp.run(['git','apply','--no-index','--unidiff-zero','--whitespace=error-all',str(delta)],cwd=dest,env=env,check=True)
    if {x.relative_to(dest).as_posix() for x in dest.rglob('*') if x.is_file()} != set(names)|{'LICENSE'}:
        raise ValueError('Unexpected patch scope')
    for name in names:
        path = dest / name
        if path.parent == dest/'src':
            path.write_text(adjust(path.name,path.read_text(encoding='utf-8')),encoding='utf-8')
    (dest/'build.py').write_text(builder(checked(files,'build.py').decode()), encoding='utf-8')
    sp.run([sys.executable,'-IB','build.py','--macos'],check=True,cwd=dest)
    html = dest/'dist/macos/LetterAssistant.html'
    validate(html.read_text(encoding='utf-8'))
    return html
