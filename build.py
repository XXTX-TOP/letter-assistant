from pathlib import Path
from base64 import b64encode
import json
import runpy
import sys
import os
from distribution_fonts import check_distribution, LICENSES
check_distribution()
root=Path(__file__).resolve().parent
# Only an explicit CI artifact transport may bypass generation. A missing or
# mismatched manifest fails closed, rather than silently building stale output.
if 'LETTER_SHARED_EDITOR_DIR' in os.environ or 'LETTER_SHARED_EDITOR_MANIFEST_SHA' in os.environ:
    sys.path.insert(0,str(root/'packaging'))
    if "--native-body-preview" in sys.argv:
        raise SystemExit("Native body preview needs an isolated build")
    from shared_editor import consume
    consume(sys.argv[1:])
    raise SystemExit(0)
src=root/'src'
dist=root/'dist'
native = '--macos' in sys.argv
linux = '--linux' in sys.argv
if linux:
    if native:
        raise ValueError('Select a single editor target')
    from sys import path
    path.insert(0, str(root/'packaging'))
    from linux import editor as desktop
    dist = dist/'linux'
native_body = '--native-body-preview' in sys.argv
if native_body and not native:
    raise SystemExit('The native body preview requires --macos')
if native:
    dist = dist/('macos-body-preview' if native_body else 'macos')
dist.mkdir(parents=True,exist_ok=True)
parts = ('header.html','layout.js','font-library.js','marks.js','letter.js','rectification.js','maintenance.js','request.js','daily.js','contract-text.js','contract.js','contract-print.js','resident.js','interview.js','assessment.js','forms.js','forms-layout.js','catalog.js','project.js','project-docx.js','preview.js','project-preview.js','font-subset.js','docx.js','song-face.js','font-sfnt.js','font-identity.js','font-sources.js','personal-fonts.js','song.js','font-availability.js','word-size.js','export-client.js',
         'vendor/inflate.js','word-archive.js','word-provenance.js','word-sections.js','word-difference.js','word-audit.js','word-audit-view.js','word-style.js','word-font-report.js','word-font-ui.js','word-forms.js','word-source.js','word-letter.js',
         'word-review.js','word-view.js','preview-selection.js','marks-ui.js','workspace.js','draft-shelf.js','professional-review.js','preflight.js','register.js','version-diff.js','filing.js','photo-drafts.js','archive-pack.js','save-client.js','font-roles.js','font-docx-proof.js','font-proof.js','editor.js','word-replacement.js','word-template.js','template-preset.js','issue-drafts.js','issue-editor.js','template-preset-ui.js','word-library.js','word-template-ui.js','word-editor.js','daily-ledger.js','daily-ledger-ui.js','daily-ui.js','contract-ui.js','forms-ui.js','notice-editor.js','notice-brand.js','team-editor.js','project-special.js','project-editor.js','layout-check.js','layout-snapshot.js','layout-proof-ui.js','backup-ui.js','guide.js','semantic-history.js','filing-sqlite.js','register-ui.js','finish-writes.js')
parts = parts[:1] + ('official-rules.js','government.js','ofd.js','ofd-layout.js','vendor/inflate.js') + tuple(
    p for p in parts[1:] if p != 'vendor/inflate.js')
if linux:
    i=parts.index('project.js')
    parts=parts[:i]+('dispatch-notice.js',)+parts[i:]
if native:
    parts += ('peer-state.js','peer-media.js','peer.js','mac-vault.js','mac-workspace.js')
parts += ('log-trace.js','log-ui.js','phrase-index.js','general-office-lexicon.js','professional-word-candidates.js','original-office-completion.js','completion-policy.js','adaptive-completion.js','inline-completion.js')
if native:
    parts += ('context-completion.js',)
# The independent native semantic provider is loaded after the shared completion controller.
parts += ('semantic-completion.js',)
# Only a capable Mac host advertises the optional plain-text sheet.
if native:
    parts += ('mac-native-body.js','mac-form-fields.js')
def part(name):
    value = (src/name).read_text(encoding='utf-8')
    return desktop.source(name, value) if linux else value

html='\n'.join(part(p) for p in parts)+'\n</script>\n</body>\n</html>\n'
journal=(src/'diagnostics.js').read_text(encoding='utf-8')
if '</script' in journal.lower():
    raise ValueError('Unexpected script delimiter in diagnostic module')
html=html.replace('<body>', '<body><script id="laJournal">\n"use strict";\n'+journal+'\n</script>', 1)
from completion_catalog import MAC_WORDS, embed_completion
if html.count(MAC_WORDS) != int(native):
    raise ValueError('Mac office words must appear once, in the Mac edition only')
html=embed_completion(html,root)

version=json.loads((root/'.codex-plugin/plugin.json').read_text(encoding='utf-8'))['version']
sys.path.insert(0,str(root/'packaging'))
import handbook
html=html.replace('%%GUIDE_DATA%%',desktop.guide(version) if linux else handbook.browser(native))
html=html.replace('%%VERSION%%',version)
# A checkout has a reproducible build identity. Source archives can lack Git metadata.
import re, subprocess
commit = 'unknown'
if (root/'.git').exists():
    try:
        sha=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,stderr=subprocess.DEVNULL,text=True).strip()
        if re.fullmatch('[0-9a-f]{40}',sha): commit=sha
    except (OSError,subprocess.SubprocessError):
        pass
html=html.replace('%%DIAGNOSTIC_COMMIT%%',commit)
html=html.replace('%%LOG_STYLE%%',(src/'log.css').read_text(encoding='utf-8'))
thread=('layout.js','font-library.js','marks.js','letter.js','project-docx.js','font-subset.js','docx.js','export-thread.js')
worker="'use strict';\n"+'\n'.join(part(p) for p in thread)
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
for token,name in [('FONT_PROOF','font-proof.html'),('WORKSPACE_CSS','workspace.css'),('REGISTER_CSS','register.css'),('GUIDE_CSS','guide.css'),('WORKSPACE_NAV','workspace-nav.html'),('WORKSPACE_ICONS','workspace-icons.svg')]:
    html=html.replace('%%'+token+'%%',(src/name).read_text(encoding='utf-8'))
html=html.replace('%%WORD_CSS%%','\n'.join((src/name).read_text(encoding='utf-8') for name in ('font-proof.css','word-panel.css','word-template.css','layout-proof.css','word-size.css','notice-brand.css','issue.css','word-audit.css')))
rules=json.dumps(json.loads((src/'word-fields.json').read_text(encoding='utf-8')),ensure_ascii=False,separators=(',',':'))
assert '</script' not in rules.lower()
html=html.replace("'%%WORD_FIELDS%%'",rules)
html=html.replace('%%SIZE_OPTIONS%%',(src/'word-size.html').read_text(encoding='utf-8'))
html=html.replace('%%WORD_PANEL%%',(src/'word-panel.html').read_text(encoding='utf-8'))
html=html.replace('%%TEMPLATE_UI%%',(src/'word-template.html').read_text(encoding='utf-8'))
html=html.replace('%%PROJECT_UI%%',part('project-panel.html'))
html=html.replace('%%PROJECT_CSS%%',(src/'project-panel.css').read_text(encoding='utf-8'))
art=json.loads((src/'assets/brand-vectors.json').read_text(encoding='utf-8'))
assert set(art)=={'color','gold','seal','paper'} and all('<script' not in svg.lower() and '</script' not in svg.lower() for svg in art.values())
html=html.replace('%%VECTOR_ART%%','\n'.join('<script type="image/svg+xml" id="art-'+k+'">'+v+'</script>' for k,v in art.items()))
if not native:
    # Use the same single-copy, precompressed OOXML members as desktop.
    # Verify the decoded preview fonts against the approved sources at build.
    import font_payload
    font_keys=dict(zip(font_payload.ALLOWED,font_payload.keys()))
    opening = '<style id="officeBaseFonts">'
    assert html.count(opening) == 1
    prefix, sheet = html.split(opening)
    rules, suffix = sheet.split('</style>', 1)
    assert rules.count('@font-face') == 2 and all('%%'+key+'%%' in rules for key in ('FANG','SONG'))
    blobs = ('<script type="text/plain" data-payload="FDF1" id="officeFontFang">%%FANG%%</script>'
             '<script type="text/plain" data-payload="FDF1" id="officeFontSong">%%SONG%%</script>')
    html = prefix + blobs + suffix
for name,path in [('LIFTPAPER',src/'assets/lift-paper.png'),('CTANNUAL',src/'assets/contract-service.jpg'),('CTJOB',src/'assets/contract-job.jpg'),('CTWATER',src/'assets/contract-watermark.jpg'),
                  ('REQUESTMARK',src/'assets/request-brand.jpg'),('RECORDMARK',src/'assets/record-brand.png'),('RECORDKEY',src/'assets/record-key.png'),('LOGO',src/'logo.jpg'),('BRAND',root/'packaging/brand.png'),('SONG',root/'fonts/Song.ttf'),('FANG',root/'fonts/LetterFang.ttf')]:
    token='%%'+name+'%%'
    if linux and name not in ('SONG','FANG'):
        if token in html:
            raise ValueError('Forbidden Linux image asset '+name)
        continue
    if native and name in ('SONG','FANG'):
        html=html.replace('data:font/ttf;base64,'+token, 'letterfont://local/'+path.stem)
    elif name in ('SONG','FANG'):
        key=font_keys[path.name]
        member=font_payload.encode(path.name,key)
        font_payload.verify_bytes(member,path.name,key)
        html=html.replace(token,b64encode(member).decode('ascii'))
    else:
        html=html.replace(token,b64encode(path.read_bytes()).decode('ascii'))
# The first style block belongs to the font loader. Native overrides must
# follow all shared breakpoints, including the compact toolbar.
assert html.count('%%PLATFORM_CSS%%') == 1
platform_css = ''.join('\n'+(src/name).read_text(encoding='utf-8') for name in ('mac-workspace.css','peer.css')) if native else ''
html=html.replace('%%PLATFORM_CSS%%',platform_css)
if native:
    assert html.index('.macOffice .top')>html.index('--top-height:60px')
    html=html.replace('font-src data:;', 'font-src letterfont:;')
    html=html.replace('connect-src letterfont:;', 'connect-src letterfont: letterfile:;')
    assert 'data:font/' not in html
    assert all('letterfont://local/'+key in html for key in ('Song','LetterFang'))
html=html.replace('%%EXTRA%%',json.dumps(json.loads((src/'extra.json').read_text(encoding='utf-8'))))
html=html.replace('%%FOOTER%%',json.dumps((src/'footer.xml').read_text(encoding='utf-8'),ensure_ascii=False))
# Embed the same reviewed local resources in both editions. The regional
# workspace registers after the identity, document and locale providers.
for layer in ('app-locale','region-host','document-center'):
    local = {'prepare': desktop.neutral_messages} if linux and layer == 'app-locale' else {}
    if linux and layer == 'document-center':
        local = {'prepare_source': desktop.source}
    html=runpy.run_path(str(src/layer/'bundle.py'))['embed'](html,root,native,**local)
notices=(root/'LICENSE').read_text(encoding='utf-8')+'\n'
notices+='\n'.join((root/'fonts'/n).read_text(encoding='utf-8') for n in LICENSES)
notices+='\njs-sha256 1.1.0\n'+(src/'vendor/sha256-LICENSE.txt').read_text(encoding='utf-8')
for licenseName in ('harfbuzzjs','harfbuzz'):
    notices+='\n'+licenseName+'\n'+(src/'vendor'/(licenseName+'-LICENSE.txt')).read_text(encoding='utf-8')
notices+='\nfflate 0.8.4 · inflateSync\n'+(src/'vendor/fflate-LICENSE.txt').read_text(encoding='utf-8')
html=html.replace('</body>', '<!--\n'+notices.replace('--','- -')+'\n-->\n</body>')
if linux:
    desktop.verify(html)
(dist/'LetterAssistant.html').write_bytes(html.encode('utf-8'))
if '--dispatch' in sys.argv and not native:
    (dist/'DispatchNotice.html').write_bytes(html.replace('<body>', '<body data-start="印发通知">', 1).encode('utf-8'))
if '--daily' in sys.argv and not native:
    (dist/'DailyReport.html').write_text(html.replace('<body>', '<body data-start="户内整改日报">', 1),encoding='utf-8')
if '--contract' in sys.argv and not native:
    (dist/'Contract.html').write_text(html.replace('<body>', '<body data-start="项目合同">', 1), encoding='utf-8')
if '--forms' in sys.argv and not native:
    for file,kind in [('Engineering','工程进度记录表'),('Incident','突发事件处理记录表'),('Ticket','工作报事单'),('Notices','电梯保养通知'),('Meeting','会议通知'),('Interview','约谈记录表'),('Assessment','考核单'),('Warning','警告通知书'),('Duties','人员分工'),('WorkDaily','工作日报'),('LiftWeekly','每周电梯安全排查报告'),('LiftMonthly','每月安全调度会议纪要')]:
        (dist/(file+'.html')).write_text(html.replace('<body>', f'<body data-start="{kind}">', 1), encoding='utf-8')
print('Built',len(html),'characters')
