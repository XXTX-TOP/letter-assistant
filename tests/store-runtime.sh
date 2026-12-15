#!/bin/bash
# CI-only runtime probe. The input app is immutable. Copy its signed resources
# into a new ad hoc test identity and compile only the test's private main.swift.
set -euo pipefail
if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_ENVIRONMENT:-}" != github-hosted ||
      "$(uname -s)" != Darwin || "$(sw_vers -productVersion | cut -d. -f1)" -lt 26 ]]; then
  echo 'Store runtime requires a GitHub-hosted macOS 26 runner.' >&2
  exit 2
fi
if [[ $# != 1 || "$1" != /*.app || ! -d "$1" || -L "$1" ]]; then
  echo 'Usage: bash tests/store-runtime.sh /absolute/path/to/Store.app' >&2
  exit 2
fi
cd "$(dirname "$0")/.."
source_app="$1"
codesign --verify --strict --deep "$source_app"
base=$(mktemp -d "${RUNNER_TEMP:?}/store-runtime.XXXXXXXX")
trap 'rm -rf "$base"' EXIT
app="$base/StoreRuntime.app"
python3 -IB - "$source_app" "$base" "$app" <<'PREPARE'
from pathlib import Path
import plistlib, shutil, subprocess, sys, uuid

source, base, app = map(Path, sys.argv[1:])
info = plistlib.loads((source/'Contents/Info.plist').read_bytes())
assert info['CFBundleExecutable'] == 'LetterAssistant'
binary = (source/'Contents/MacOS/LetterAssistant').read_bytes()
assert b'STORE_DOCX' not in binary and b'StoreSmoke.docx' not in binary
assert not (source/'Contents/MacOS/LetterPeer').exists()
resources = source/'Contents/Resources'
for name in ['LetterAssistant.html','Privacy.html','Support.html','Notices.txt']:
    assert (resources/name).stat().st_size > 0
(app/'Contents/MacOS').mkdir(parents=True)
shutil.copytree(resources,app/'Contents/Resources')
info.update(CFBundleIdentifier='com.xxtx.storecheck.a'+uuid.uuid4().hex[:12],CFBundleName='StoreRuntime',
            CFBundleDisplayName='StoreRuntime',CFBundleExecutable='StoreRuntime')
(app/'Contents/Info.plist').write_bytes(plistlib.dumps(info))
entitlements = (Path('packaging/store')/'Store.entitlements').read_bytes()
archive_ent = subprocess.check_output(['codesign','--display','--entitlements','-','--xml',source])
assert plistlib.loads(entitlements) == plistlib.loads(archive_ent)
(base/'sandbox.plist').write_bytes(entitlements)
main = Path('packaging/main.swift').read_text()
def hook(old,new):
    global main
    if main.count(old) != 1:
        raise SystemExit('Store fixture needs the current LetterApp entry point')
    main = main.replace(old,new)

# Match the archive's normal launch via Launch Services and report only
# synthetic test stages and error codes. Nothing is logged from a user's app.
def stage(point, label):
    hook(point,point+'\n        print("STORE_STAGE '+label+'");fflush(stdout)')
stage('let app=NSApplication.shared','app')
stage('func applicationDidFinishLaunching(_ notification: Notification) {','launched')
stage('window.makeKeyAndOrderFront(nil)','window')
hook('window=NSWindow(contentRect:rect,','window=StoreCaptureWindow(contentRect:rect,')
stage('web.loadFileURL(page,allowingReadAccessTo:page)','load')
stage('func webView(_ webView:WKWebView,didCommit navigation:WKNavigation!) {','commit')
term='func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {'
hook(term,term+'\n        print("STORE_FAIL web-content-terminated");fflush(stdout);exit(13)')
nav='decisionHandler(action.request.url?.resolvingSymlinksInPath() == page.resolvingSymlinksInPath() ? .allow : .cancel)'
hook(nav,'''if action.request.url?.resolvingSymlinksInPath() != page.resolvingSymlinksInPath() {
            print("STORE_STAGE navigation-declined");fflush(stdout)
        }
        '''+nav)
for method in ('didFailProvisionalNavigation','didFail'):
    point=method+' navigation:WKNavigation!,withError error:Error) {finishStartup(false)}'
    hook(point,point[:-1]+';print("STORE_FAIL '+method+'",(error as NSError).domain,(error as NSError).code);fflush(stdout);exit(12)}')
# Substitute the save panel decision only. The WebKit file stream, native writer,
# checksum, local ledger and document exporter remain the shipping code.
hook('private lazy var transfers = NativeFiles(page)', '''private lazy var transfers = NativeFiles(page,choose:{ name,_ in
        if name.hasSuffix(".草稿.json") {return LetterApp.draftCopy}
        return name.hasSuffix(".docx") ? LetterApp.smokeTarget:nil
    })''')
# Use the sandbox container in place of the PDF save panel. No changes to
# page capture, assembly, file persistence, archiving or receipt handling.
start = main.index('        let panel=NSSavePanel()',main.index('private func printDocument('))
finish = main.index('    private func finishPDF(',start)
hook(main[start:finish],'''        self.createPDF(Self.smokeTarget.deletingPathExtension().appendingPathExtension("pdf"))
    }
''')
# Only replace the system panel decision. File inputs and native commands
# still have to dispatch their ordinary WebKit callbacks to complete the test.
start=main.index('        let panel=NSOpenPanel()',main.index('runOpenPanelWith parameters:'))
finish=main.index('    func webView(',start)
hook(main[start:finish],'''        answerOpenPanel(completionHandler)
    }
''')
import base64
inputs=base64.b64encode(Path('tests/store-fixtures.json').read_bytes()).decode('ascii')
hook('\n}\n@main','\n'+Path('tests/StoreBookmark.swift.inc').read_text()+'\n'+Path('tests/StoreRuntime.swift.inc').read_text()+'\n}\n@main')
hook('__STORE_TEST_FILES__',inputs)
# Unexpected prompts must fail the job, never silently grant permission.
begin = main.index('        let alert=NSAlert()',main.index('runJavaScriptConfirmPanelWithMessage'))
end = main.index('    // Capture each measured page',begin)
hook(main[begin:end],r'''        if message == "本机未能加载 仿宋_GB2312，预览将使用备用字体。\n继续导出吗？" {
            print("STORE_STAGE missing local font fallback")
            completionHandler(true)
            return
        }
        completionHandler(false)
        print("STORE_FAIL unexpected confirmation")
        exit(9)
    }
''')
(base/'main.swift').write_text(main)
PREPARE
swiftc -parse-as-library -target "$(uname -m)-apple-macos11.0" \
  -D MAC_APP_STORE -D STORE_RUNTIME_TEST -module-cache-path "$RUNNER_TEMP/Store/DerivedData/ModuleCache.noindex" \
  -framework Cocoa -framework WebKit "$base/main.swift" \
  packaging/MacWorkspace.swift packaging/MacInspector.swift packaging/NativeHelp.swift \
  packaging/NativeMedia.swift packaging/NativeFiles.swift packaging/LayoutProof.swift \
  packaging/VaultStore.swift packaging/NativeVault.swift packaging/StoreFolderAccess.swift -o "$app/Contents/MacOS/StoreRuntime"
codesign --force --sign - --options runtime --timestamp=none --entitlements "$base/sandbox.plist" "$app"
codesign --verify --strict --deep "$app"
cmp "$app/Contents/Resources/LetterAssistant.html" "$source_app/Contents/Resources/LetterAssistant.html"
python3 -IB - "$app" "$base" <<'CHECK'
import base64, io, os, plistlib, struct, subprocess, sys, zlib
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

app, base = map(Path, sys.argv[1:])
entitlements = subprocess.check_output(['codesign','--display','--entitlements','-','--xml',app])
assert plistlib.loads(entitlements) == plistlib.loads((base/'sandbox.plist').read_bytes())
# No credentials or document paths are passed to Launch Services.
env = {k:os.environ[k] for k in ('PATH','HOME','TMPDIR','LANG','USER','LOGNAME','__CF_USER_TEXT_ENCODING') if k in os.environ}
def launch(title,app,flags):
    print('Sandbox case',title,flush=True)
    out,err=base/(title+'.out'),base/(title+'.err')
    out.touch(mode=0o600)
    err.touch(mode=0o600)
    try:
        res=subprocess.run(['/usr/bin/open','-n','-W','--stdout',out,'--stderr',err,app,'--args',*flags],
                           cwd=base,env=env,stdin=subprocess.DEVNULL,timeout=120)
        ok=not res.returncode
    except subprocess.TimeoutExpired:
        print('Store runtime timed out',title)
        ok=False
    lines=out.read_bytes().splitlines()
    for row in lines:
        if row.startswith((b'STORE_FAIL ',b'STORE_STAGE ')):
            print(row.decode(errors='replace')[:200],flush=True)
    ok=ok and not any(row.startswith(b'STORE_FAIL ') for row in lines)
    return lines if ok else []
initial=launch('select-folder',app,['--seed-folder'])
renewed=launch('reopen-folder',app,['--reopen-folder']) if initial else []
lines=launch('editor',app,[])
assert b'STORE_STAGE bookmark opted in without key' in initial, 'Folder selection did not complete'
assert b'STORE_STAGE bookmark relaunch, password and forget verified' in renewed, 'No fresh-process bookmark proof'
assert b'STORE_STAGE bookmark invalid, changed, missing and reselect verified' in renewed, 'No re-selection proof'
if not lines:
    raise SystemExit('Sandboxed editor did not complete')
payloads = [line.split(b' ',1)[1] for line in lines if line.startswith(b'STORE_DOCX ')]
assert len(payloads)==1, 'Missing or duplicate native output'
data=base64.b64decode(payloads[0],validate=True)
w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
with ZipFile(io.BytesIO(data)) as doc:
    assert doc.testzip() is None
    names = doc.namelist()
    assert len(names)==len(set(names))
    assert not any(n.lower().startswith('word/fonts/') or
                   n.lower().endswith(('.odttf','.ttf','.ttc','.otf','.woff','.woff2')) for n in names)
    for name in names:
        if name.endswith(('.xml','.rels')):
            root=ET.fromstring(doc.read(name))
            assert not any(el.tag.startswith(w+'embed') or el.tag==w+'saveSubsetFonts' for el in root.iter())
            if name.endswith('.rels'):
                assert not any(el.get('TargetMode')=='External' or el.get('Type','').endswith('/font') for el in root)
    word=ET.fromstring(doc.read('word/document.xml'))
    text=''.join(el.text or '' for el in word.iter(w+'t'))
    for value in ('清溪里社区服务中心','工程服务部','清溪里设施维护中心','LH/GC-2026-06-016','关于复核公共区域照明情况的函',
                  '为方便居民夜间出行，拟于6月18日19时30分开展公共区域照明联合巡查。',
                  '请安排维护人员在北门服务站集合，沿主步道、连廊和地下车库入口逐段核对灯具亮度及开关时间。',
                  '请在平面图上标注需维修的点位，并于6月19日前反馈维修安排。','感谢贵单位的支持与配合。'):
        assert value in text, f'Synthetic letter content missing {value}'
    assert any(el.get(w+'eastAsia') for el in word.iter(w+'rFonts'))
# Only publish the image after confirming the very same letter was exported.
screens=Path(os.environ['RUNNER_TEMP'])/'store-screens'
screens.mkdir(exist_ok=True)
assert not screens.is_symlink()
def save_screen(payload,filename):
    png=base64.b64decode(payload,validate=True)
    assert png.startswith(b'\x89PNG\r\n\x1a\n')
    offset=8
    compressed=bytearray()
    while offset<len(png):
        length,kind=struct.unpack_from('>I4s',png,offset)
        end=offset+8+length
        block=png[offset+8:end]
        assert zlib.crc32(kind+block)==struct.unpack_from('>I',png,end)[0]
        assert kind!=b'tRNS', 'Screenshot must have no transparency'
        if offset==8:
            assert kind==b'IHDR' and struct.unpack('>IIBBBBB',block)==(1440,900,8,2,0,0,0), 'Expected 1440x900, RGB without alpha'
        elif kind==b'IDAT':
            compressed.extend(block)
        elif kind==b'IEND':
            assert length==0 and end+4==len(png)
            break
        offset=end+4
    else:
        raise SystemExit('Incomplete window snapshot')
    assert len(zlib.decompress(compressed))==900*(1+1440*3)
    with (screens/filename).open('xb') as output:
        output.write(png)
    print(f'Store screenshot saved: {filename} (1440x900 RGB)')

images=[line.split(b' ',1)[1] for line in lines if line.startswith(b'STORE_PNG ')]
assert len(images)==1, 'Missing or duplicate window snapshot'
save_screen(images[0],'1-letter.png')
notices=[line.split(b' ',1)[1] for line in lines if line.startswith(b'STORE_NOTICE ')]
if notices:
    assert len(notices)==1, 'Duplicate notice snapshot'
    save_screen(notices[0],'2-notice.png')
print('Store runtime passed: sandbox, AppKit, local information windows, PDF/JSON controls, DOCX, single-page PDF both saved ledger hashes, picker cancellation, DOCX import and legacy files.')
CHECK
