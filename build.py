from pathlib import Path
from base64 import b64encode
import json
import sys
from distribution_fonts import check_distribution, LICENSES
root=Path(__file__).resolve().parent
src=root/'src'
dist=root/'dist'
native = '--macos' in sys.argv
store = '--app-store' in sys.argv
if store and sorted(sys.argv[1:]) != ['--app-store','--macos']:
    sys.exit('Use build.py --macos --app-store without other build modes.')
sys.path.insert(0,str(root/'packaging'))
if store:
    import store_assets

def source(name):
    text=(src/name).read_text(encoding='utf-8')
    return store_assets.source(name,text) if store else text

# Keep the legacy OFL fixture away from every production packaging path.
bundled = '--with-fonts' in sys.argv
if bundled:
    if native or len(sys.argv)!=2:
        sys.exit('The OFL test fixture cannot be used for a distributable build.')
    check_distribution()
    dist = dist/'font-fixture'
if native:
    dist = dist/('mac-store' if store else 'macos')
dist.mkdir(parents=True,exist_ok=True)
parts = ('header.html','layout.js','font-library.js','marks.js','letter.js','rectification.js','maintenance.js','request.js','daily.js','contract-text.js','contract.js','contract-print.js','resident.js','interview.js','assessment.js','forms.js','forms-layout.js','catalog.js','project.js','project-docx.js','preview.js','project-preview.js','font-subset.js','docx.js','song-face.js','personal-fonts.js','song.js','font-availability.js','word-size.js','export-client.js',
         'vendor/inflate.js','word-archive.js','word-provenance.js','word-sections.js','word-difference.js','word-audit.js','word-audit-view.js','word-style.js','word-font-report.js','word-font-ui.js','word-forms.js','word-source.js','word-letter.js',
         'word-review.js','word-view.js','preview-selection.js','marks-ui.js','workspace.js','draft-shelf.js','preflight.js','register.js','version-diff.js','filing.js','photo-drafts.js','archive-pack.js','save-client.js','editor.js','word-replacement.js','word-template.js','template-preset.js','issue-drafts.js','issue-editor.js','template-preset-ui.js','word-library.js','word-template-ui.js','word-editor.js','daily-ledger.js','daily-ledger-ui.js','daily-ui.js','contract-ui.js','forms-ui.js','notice-editor.js','notice-brand.js','team-editor.js','project-special.js','project-editor.js','layout-check.js','layout-snapshot.js','layout-proof-ui.js','backup-ui.js','guide.js','register-ui.js','finish-writes.js')
if native:
    if not store:
        parts += ('peer-state.js','peer-media.js','peer.js')
    parts += ('mac-vault.js','mac-workspace.js')
html='\n'.join(source(p) for p in parts)+'\n</script>\n</body>\n</html>\n'
version=json.loads((root/'.codex-plugin/plugin.json').read_text(encoding='utf-8'))['version']
import handbook
guide=handbook.browser(native)
html=html.replace('%%GUIDE_DATA%%',store_assets.guide(guide) if store else guide)
html=html.replace('%%VERSION%%',version)
html=html.replace('%%BUNDLED_FONTS%%',json.dumps(bundled))
if bundled:
    css='\n'.join('@font-face{font-family:"Letter '+family+'";src:url("data:font/ttf;base64,'+
                  b64encode((root/'fonts'/name).read_bytes()).decode('ascii')+'") format("truetype")}'
                  for family,name in [('Fang','LetterFang.ttf'),('Song','Song.ttf')])
else:
    css=''
html=html.replace('%%BASE_FONTS%%',css)
thread=('layout.js','font-library.js','marks.js','letter.js','project-docx.js','font-subset.js','docx.js','export-thread.js')
worker="'use strict';\nconst packagedOfficeFonts="+json.dumps(bundled)+";\n"+'\n'.join(source(p) for p in thread)
assert '</script' not in worker.lower()
html=html.replace('%%EXPORT_THREAD%%',worker)
print_rules=json.dumps(json.loads((src/'print-rules.json').read_text(encoding='utf-8')),ensure_ascii=False,separators=(',',':'))
assert '</script' not in print_rules.lower() and html.count("'%%PRINT_RULES%%'")==2
html=html.replace("'%%PRINT_RULES%%'",print_rules)
from hashlib import sha256
subset=(src/'vendor/harfbuzz-subset.wasm').read_bytes()
assert sha256(subset).hexdigest()=='62415fe6bad92ef16f3e5d2dbed6c66a4adec7f5a59c6d27084811c92cce1ba5'
html=html.replace('%%SUBSET_PROGRAM%%',b64encode(subset).decode('ascii'))
checksum=(src/'vendor/sha256.min.js').read_bytes().replace(b'\r\n',b'\n')
assert sha256(checksum).hexdigest()=='792c87cfbc183908a9ac5f7d4d517bfa95b1fcf3011274efa7cfd0388ee473a4'
digest_worker=checksum.decode()+'\n'+(src/'ledger-digest-worker.js').read_text(encoding='utf-8')
assert '</script' not in digest_worker.lower()
html=html.replace('%%HASH_THREAD%%',digest_worker)
html=html.replace('%%FACES%%',json.dumps(json.loads((src/'faces.json').read_text(encoding='utf-8')),ensure_ascii=False,separators=(',',':')))
for token,name in [('WORKSPACE_CSS','workspace.css'),('REGISTER_CSS','register.css'),('GUIDE_CSS','guide.css'),('WORKSPACE_NAV','workspace-nav.html'),('WORKSPACE_ICONS','workspace-icons.svg')]:
    html=html.replace('%%'+token+'%%',(src/name).read_text(encoding='utf-8'))
html=html.replace('%%WORD_CSS%%','\n'.join((src/name).read_text(encoding='utf-8') for name in ('word-panel.css','word-template.css','layout-proof.css','word-size.css','notice-brand.css','issue.css','word-audit.css')))
rules=json.dumps(json.loads((src/'word-fields.json').read_text(encoding='utf-8')),ensure_ascii=False,separators=(',',':'))
assert '</script' not in rules.lower()
html=html.replace("'%%WORD_FIELDS%%'",rules)
html=html.replace('%%SIZE_OPTIONS%%',(src/'word-size.html').read_text(encoding='utf-8'))
html=html.replace('%%WORD_PANEL%%',(src/'word-panel.html').read_text(encoding='utf-8'))
html=html.replace('%%TEMPLATE_UI%%',(src/'word-template.html').read_text(encoding='utf-8'))
html=html.replace('%%PROJECT_UI%%',source('project-panel.html'))
html=html.replace('%%PROJECT_CSS%%',(src/'project-panel.css').read_text(encoding='utf-8'))
if not store:
    art=json.loads((src/'assets/brand-vectors.json').read_text(encoding='utf-8'))
    assert set(art)=={'color','gold','seal','paper'} and all('<script' not in svg.lower() and '</script' not in svg.lower() for svg in art.values())
    html=html.replace('%%VECTOR_ART%%','\n'.join('<script type="image/svg+xml" id="art-'+k+'">'+v+'</script>' for k,v in art.items()))
    for name,path in [('LIFTPAPER',src/'assets/lift-paper.png'),('CTANNUAL',src/'assets/contract-service.jpg'),('CTJOB',src/'assets/contract-job.jpg'),('CTWATER',src/'assets/contract-watermark.jpg'),
                      ('REQUESTMARK',src/'assets/request-brand.jpg'),('RECORDMARK',src/'assets/record-brand.png'),('RECORDKEY',src/'assets/record-key.png'),('LOGO',src/'logo.jpg'),('BRAND',root/'packaging/brand.png')]:
        token='%%'+name+'%%'
        html=html.replace(token,b64encode(path.read_bytes()).decode('ascii'))
# The first style block belongs to the font loader. Native overrides must
# follow all shared breakpoints, including the compact toolbar.
assert html.count('%%PLATFORM_CSS%%') == 1
platform_css = ''
if native:
    platform_css = '\n'+source('mac-workspace.css')
    if not store:
        platform_css += '\n'+source('peer.css')
html=html.replace('%%PLATFORM_CSS%%',platform_css)
if native:
    assert html.index('.macOffice .top')>html.index('--top-height:60px')
    html=html.replace('connect-src letterfont:;', 'connect-src letterfont: letterfile:;')
if not bundled and ('data:font/' in html or 'url(' in css or 'letterfont://local/LetterFang' in html or 'letterfont://local/Song' in html):
    raise ValueError('Unexpected font payload in desktop editor')
html=html.replace('%%EXTRA%%',json.dumps(json.loads((src/'extra.json').read_text(encoding='utf-8'))))
html=html.replace('%%FOOTER%%',json.dumps((src/'footer.xml').read_text(encoding='utf-8'),ensure_ascii=False))
notices=(root/'LICENSE').read_text(encoding='utf-8')+'\n'
if bundled:
    notices+='\n'.join((root/'fonts'/n).read_text(encoding='utf-8') for n in LICENSES)
notices+='\njs-sha256 1.1.0\n'+(src/'vendor/sha256-LICENSE.txt').read_text(encoding='utf-8')
for licenseName in ('harfbuzzjs','harfbuzz'):
    notices+='\n'+licenseName+'\n'+(src/'vendor'/(licenseName+'-LICENSE.txt')).read_text(encoding='utf-8')
notices+='\nfflate 0.8.4 · inflateSync\n'+(src/'vendor/fflate-LICENSE.txt').read_text(encoding='utf-8')
html=html.replace('</body>', '<!--\n'+notices.replace('--','- -')+'\n-->\n</body>')
if store:
    import store_ui
    html=store_ui.prepare(html)
    store_assets.verify(html)
(dist/'LetterAssistant.html').write_bytes(html.encode('utf-8'))
if '--daily' in sys.argv and not native:
    (dist/'DailyReport.html').write_text(html.replace('<body>', '<body data-start="户内整改日报">', 1),encoding='utf-8')
if '--contract' in sys.argv and not native:
    (dist/'Contract.html').write_text(html.replace('<body>', '<body data-start="项目合同">', 1), encoding='utf-8')
if '--forms' in sys.argv and not native:
    for file,kind in [('Engineering','工程进度记录表'),('Incident','突发事件处理记录表'),('Ticket','工作报事单'),('Notices','电梯保养通知'),('Meeting','会议通知'),('Interview','约谈记录表'),('Assessment','考核单'),('Warning','警告通知书'),('Duties','人员分工'),('WorkDaily','工作日报'),('LiftWeekly','每周电梯安全排查报告'),('LiftMonthly','每月安全调度会议纪要')]:
        (dist/(file+'.html')).write_text(html.replace('<body>', f'<body data-start="{kind}">', 1), encoding='utf-8')
print('Built',len(html),'characters')
