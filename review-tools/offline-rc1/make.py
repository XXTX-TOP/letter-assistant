import sys,json,re,hashlib,base64
from pathlib import Path
sys.path.insert(0,'packaging')
import store_assets as a
if not __debug__ or len(sys.argv)!=1: raise SystemExit('Use python3 -B make.py with no options')
assert hashlib.sha256(Path('packaging/store_assets.py').read_bytes()).hexdigest()=='92134ac7f785f67d5edd53b2130b5e62d21eaa0cde367fdb96fb6e93f998b1f0'
assert "knownNames" not in Path("src/template-preset.js").read_text()
(obsolete,)=[k for k in a.REPLACEMENTS["template-preset.js"] if k.startswith("const knownNames=text=>text.match(")]
del a.REPLACEMENTS["template-preset.js"][obsolete]
v='1.6.12-rc.1'
assert hashlib.sha256(Path('src/layout-check.js').read_bytes()).hexdigest()=='8a1d29b55842d3fe2852c21c9549360e89f2fb312952067cab503fbe89f38290'
def srcfile(p):
    txt=a.source(p,Path('src',p).read_text())
    if p=='guide.js':
        assert txt.count("'letter.notice.")==2
        txt=txt.replace("'letter.notice.","'la1612rc1.notice.")
    if p=='word-size.js':
        assert txt.count("'letter.word.subset.1'")==1
        txt=txt.replace("'letter.word.subset.1'","'la1612rc1.word.subset.1'")
    return txt.replace('letter.store.', 'la1612rc1.').replace('bfwy.', 'la1612rc1.').replace('LetterAssistant.fonts.1','LA1612rc1.fonts.1')
s=Path('build.py').read_text()
s=s[:s.index('art=json.loads')]+"for name,path in [("+s[s.index("'SONG',root/"):]
s=s.replace("(src/p).read_text(encoding='utf-8')",'srcfile(p)').replace("(src/name).read_text(encoding='utf-8')",'srcfile(name)').replace("handbook.browser(native)","a.guide(handbook.browser(native))").replace("version=json.loads((root/'.codex-plugin/plugin.json').read_text(encoding='utf-8'))['version']","version=v")
s=s[:s.index("(dist/'LetterAssistant.html').write_bytes")]
s=s.replace("(src/'project-panel.html').read_text(encoding='utf-8')","srcfile('project-panel.html')")
exec(compile(s,'build.py','exec'),globals())
html=a.section(html,"  if(unit.includes(","  if(projectDocs.team.is(d.kind))")
html=html.replace('<h1>工作联系函助手</h1>','<h1>文书助手 · 1.6.12-rc.1</h1>').replace('["更新日志","1.6.11','["更新日志","1.6.12-rc.1　非商业离线测试，仅用虚构资料。修复同一行混用字体时漏报。独立保存测试草稿。","1.6.11')
html=html.replace('<title>工作联系函助手</title>',f'<title>工作联系函助手 · {v} 非商业离线测试</title>').replace('connect-src letterfont:;', "connect-src 'none';")
assert not any(x in html for x in ('letter.notice.','letter.word.subset.','letter.peer.'))
assert not any(x in html for x in a.FORBIDDEN+('letter.store.','bfwy.','LetterAssistant.fonts.1'))
assert not re.search(r'data:image/[^,\s"\']+,[a-zA-Z0-9+/]{24}|<script[^>]+type="image/svg\+xml"', html,re.I)
assert set(re.findall(r'%%[A-Z_]+%%',html))=={'%%FIELDS%%'}
assert html.count('data:font/ttf;base64,')==2
assert Path('src/layout-check.js').read_text() in html
print('versions',html.count(v))
assert hashlib.sha256(html.replace('la1612rc1.notice.','letter.notice.').replace('la1612rc1.word.subset.1','letter.word.subset.1').encode()).hexdigest()=='ac8c52a7b3a31d9ff2158ee0f48a2e3b160a2c47138f9f193e306b3d6d774fe9'
with (dist/'LetterAssistant-1.6.12-rc.1-Offline.html').open('xb') as f:
    f.write(html.encode())
print(hashlib.sha256(html.encode()).hexdigest())
