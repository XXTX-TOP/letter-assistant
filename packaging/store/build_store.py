"""Build the notarization-independent Mac App Store target. Never upload or install it."""
import argparse
import html
import json
from pathlib import Path
import plistlib
import platform
import re
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / 'dist' / 'mac-store'
ENTITLEMENTS = HERE / 'Store.entitlements'
NAME = '工作联系函助手'
EXE = 'LetterAssistant'
BUNDLE = 'com.xxtx.letter-assistant.store'
VERSION = json.loads((ROOT / '.codex-plugin/plugin.json').read_text('utf-8'))['version']
FILES = 'main MacWorkspace MacInspector NativeHelp NativeMedia NativeFiles LayoutProof VaultStore NativeVault StoreFolderAccess'.split()
SOURCES = [ROOT / 'packaging' / (s + '.swift') for s in FILES]
RESOURCES = {'LetterAssistant.html', 'Letter.icns', 'Privacy.html', 'Support.html', 'Notices.txt',
             'PrivacyInfo.xcprivacy'}
DISTRIBUTION = { 'com.apple.security.app-sandbox': True,
                 'com.apple.security.network.client': True,
                 'com.apple.security.files.bookmarks.app-scope': True,
                 'com.apple.security.files.user-selected.read-write': True }
FORBIDDEN = ('/usr/bin/osascript', 'Library/Containers/com.microsoft.Word', 'com.microsoft.Word',
             'Library/Application Support/com.xxtx.letter-assistant/Previous', 'LetterPeer',
             'update-ed25519.pub', 'gh release download', 'github.com/XXTX-TOP/letter-assistant',
             'STORE_DOCX', 'StoreSmoke.docx', '--seed-folder', '--reopen-folder', 'LETTER_NATIVE_METRICS', 'wordCount', 'WordAddin')

def require(condition, message):
    if not condition:
        raise SystemExit(message)

def run(*args):
    subprocess.run(args, check=True, cwd=ROOT)

def read(*args):
    return subprocess.check_output(args, cwd=ROOT, stderr=subprocess.DEVNULL)

def public_links():
    # Prefer a single source of truth for the owner-facing and published links.
    listing = (ROOT/'docs/mac-store/listing.md').read_text('utf-8')
    fields = {}
    for name in ('privacy', 'support'):
        urls = re.findall(r'\((https://github\.com/XXTX-TOP/letter-assistant/blob/[a-zA-Z0-9._/-]+/docs/mac-store/'
                          + name + r'\.md)\)', listing)
        require(len(urls)==1 and '/..' not in urls[0], 'Check the public URL for '+name)
        fields['Letter'+name.title()+'URL'] = urls[0]
    return fields

def policy(name):
    # One reviewed source for the in-app page and the public support/metadata URL.
    md = (ROOT / 'docs/mac-store' / (name.lower()+'.md')).read_text('utf-8')
    def element(block):
        level = 'h2' if block.startswith('## ') else 'h1' if block.startswith('# ') else 'p'
        return '<{0}>{1}</{0}>'.format(level, html.escape(block.lstrip('# '), quote=False))
    return ('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' +
            html.escape(md.splitlines()[0].lstrip('# ')) + '</title></head><body>\n' +
            '\n'.join(element(p) for p in md.strip().split('\n\n')) + '\n</body></html>\n').encode()

def inputs():
    notices = ['工作联系函助手 · 使用许可及第三方声明', (ROOT/'LICENSE').read_text('utf-8')]
    for name in ('fflate', 'harfbuzz', 'harfbuzzjs', 'sha256'):
        notices += [name, (ROOT/f'src/vendor/{name}-LICENSE.txt').read_text('utf-8')]
    return {
        'Letter.icns': (ROOT/'packaging/Letter.icns').read_bytes(),
        'PrivacyInfo.xcprivacy': (HERE/'PrivacyInfo.xcprivacy').read_bytes(),
        'Privacy.html': policy('Privacy'), 'Support.html': policy('Support'),
        'Notices.txt': '\n\n'.join(notices).encode(),
        'LetterAssistant.html': (OUT/'LetterAssistant.html').read_bytes(),
    }

def prepare(work, build, bundle):
    require(re.fullmatch('[1-9][0-9]{0,3}', build), 'Use an incrementing build number from 1 to 9999')
    require(re.fullmatch(r'[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+){2,}', bundle) and
            bundle.lower() not in ('com.xxtx.letter-assistant', 'com.xxtx.letter-assistant.preview'),
            'Use a separate, registered store bundle identifier')
    run(sys.executable, '-B', ROOT/'build.py', '--macos', '--app-store')
    resources = work / 'Resources'
    resources.mkdir(parents=True)
    for key, data in inputs().items():
        (resources/key).write_bytes(data)
    info = dict(CFBundleInfoDictionaryVersion='6.0', CFBundlePackageType='APPL',
                CFBundleExecutable=EXE, CFBundleName=NAME, CFBundleDisplayName=NAME,
                CFBundleIdentifier=bundle, CFBundleShortVersionString=VERSION, CFBundleVersion=build,
                CFBundleDevelopmentRegion='zh-Hans', CFBundleLocalizations=['zh-Hans'],
                CFBundleSupportedPlatforms=['MacOSX'], CFBundleIconFile='Letter.icns',
                NSHumanReadableCopyright='© 熊世洁', NSHighResolutionCapable=True,
                LSApplicationCategoryType='public.app-category.productivity',
                LSMinimumSystemVersion='11.0', NSPrincipalClass='NSApplication')
    info.update(public_links())
    require(plistlib.loads(ENTITLEMENTS.read_bytes()) == DISTRIBUTION, 'Unexpected sandbox permissions')
    return info

def swift_compatibility(root):
    # Xcode embeds its Swift concurrency runtime for deployment to macOS 11.
    # No third-party frameworks, helper apps, loose files or symlinks are allowed.
    folder = root/'Frameworks'
    if not folder.exists():
        return None
    library = folder/'libswift_Concurrency.dylib'
    require(not folder.is_symlink() and folder.is_dir() and set(folder.iterdir()) == {library} and
            library.is_file() and not library.is_symlink(), 'Unexpected framework or library')
    return library

def check(app, bundle, signed=False, team=None, build=None, local_arch=None):
    # Only this explicit, single-executable allowlist is acceptable. HTML and
    # local documents are byte-compared with the inputs, including licenses.
    root = app/'Contents'
    require(app.is_dir() and not app.is_symlink(), 'Expected a real application bundle')
    require(all(not p.is_symlink() for p in app.rglob('*')), 'Unexpected symlink in app')
    require({p.name for p in app.iterdir()} == {'Contents'}, 'Unexpected top-level item')
    require({p.name for p in root.iterdir()} <= {'MacOS','Resources','Info.plist','_CodeSignature',
             'PkgInfo','embedded.provisionprofile','Frameworks'}, 'Unexpected item outside resources')
    compatibility = swift_compatibility(root)
    require({p.name for p in (root/'MacOS').iterdir()} == {EXE}, 'Unexpected helper or binary')
    require({p.name for p in (root/'Resources').iterdir()} == RESOURCES, 'Unexpected packaged resources')
    for key, data in inputs().items():
        item = root/'Resources'/key
        require(item.is_file() and not item.stat().st_mode & 0o111, 'Executable resource '+key)
        if key == 'PrivacyInfo.xcprivacy':
            require(plistlib.loads(item.read_bytes()) == plistlib.loads(data), 'Privacy manifest changed')
        else:
            require(item.read_bytes() == data, 'Release resource mismatch: '+key)
    info = plistlib.loads((root/'Info.plist').read_bytes())
    expected = {'CFBundleIdentifier':bundle, 'CFBundleExecutable':EXE, 'CFBundlePackageType':'APPL',
                'CFBundleSupportedPlatforms':['MacOSX'], 'CFBundleShortVersionString':VERSION,
                'CFBundleDisplayName':NAME, 'CFBundleIconFile':'Letter.icns',
                'LSApplicationCategoryType':'public.app-category.productivity'}
    expected.update(public_links())
    require(all(info.get(k)==v for k,v in expected.items()), 'Store metadata mismatch')
    require(re.fullmatch('[1-9][0-9]{0,3}', info.get('CFBundleVersion','')) and
            (not build or info['CFBundleVersion']==build), 'Check build number')
    require(not any('UsageDescription' in k or k in ('NSAppTransportSecurity','NSBonjourServices',
                'LSUIElement','LSBackgroundOnly') for k in info), 'Unexpected permission/background declaration')
    run('/usr/bin/codesign', '--verify', '--strict', '--deep', app)
    binary = root/'MacOS'/EXE
    payload = binary.read_bytes()
    for marker in FORBIDDEN:
        require(marker.encode() not in payload, 'Non-store code in binary: '+marker)
    arches = read('/usr/bin/lipo', '-archs', binary).decode().split()
    target = {local_arch} if local_arch and not signed else {'arm64','x86_64'}
    require(set(arches)==target, 'Unexpected architecture set for this target')
    if compatibility:
        compatible = set(read('/usr/bin/lipo', '-archs', compatibility).decode().split())
        require(target <= compatible, 'Missing Swift compatibility slice')
        run('/usr/bin/codesign', '--verify', '--strict', compatibility)
        # Check the install name, not just the name of the on-disk file.
        names = read('/usr/bin/otool','-D',compatibility).decode().splitlines()
        require('@rpath/libswift_Concurrency.dylib' in names or
                '/usr/lib/swift/libswift_Concurrency.dylib' in names, 'Unexpected Swift library install name')
    for arch in arches:
        ent = plistlib.loads(read('/usr/bin/codesign','--display','--arch',arch,'--entitlements','-','--xml',app))
        require(all(ent.get(k) is True for k in DISTRIBUTION), 'Sandbox not enabled: '+arch)
        optional = {'com.apple.application-identifier', 'com.apple.developer.team-identifier',
                    'com.apple.security.get-task-allow', 'get-task-allow', 'keychain-access-groups'}
        allowed = optional if signed else set()
        require(set(ent)-DISTRIBUTION.keys() <= allowed, 'Unreviewed entitlement: '+arch)
        require(not ent.get('com.apple.security.get-task-allow') and not ent.get('get-task-allow'),
                'Development debugger access is enabled')
        meta = read('/usr/bin/xcrun','vtool','-arch',arch,'-show-build',binary).decode()
        require(re.search(r'platform\s+MACOS\b', meta), 'Not macOS: '+arch)
        details = subprocess.check_output(['/usr/bin/codesign','-dvv','--arch',arch,app],
                                          stderr=subprocess.STDOUT).decode()
        require(re.search(r'^CodeDirectory .*flags=.*\bruntime\b',details,re.M), 'Hardened runtime is disabled')
        if signed:
            require('Signature=adhoc' not in details and 'TeamIdentifier=not set' not in details and
                    re.search(r'^Authority=(Apple Distribution|3rd Party Mac Developer Application):',
                              details, re.M), 'Not signed for Mac App Store distribution')
            require(team and re.fullmatch(r'[A-Z0-9]{10}',team) and
                    'TeamIdentifier='+team+'\n' in details, 'Check distribution team')
            if 'com.apple.application-identifier' in ent:
                require(ent['com.apple.application-identifier'].endswith('.'+bundle), 'App ID mismatch')
            require(ent.get('com.apple.developer.team-identifier',team)==team, 'Entitlement team mismatch')
    if signed:
        # A printable certificate label alone is not evidence of an Apple-issued
        # identity. Check the actual chain and organizational unit on every slice.
        requirement = f'-R=anchor apple generic and certificate leaf[subject.OU] = "{team}"'
        run('/usr/bin/codesign','--verify','--strict','--all-architectures',requirement,app)
    print(f'Checked {bundle} {VERSION} ({info["CFBundleVersion"]}) | macOS {sorted(arches)} | sandbox + selected files + app-scoped bookmarks + WebKit client')

def local(work, info):
    # For a local build from the Command Line Tools. This path can never export a store installer.
    app = work / 'validation' / (NAME+'.app')
    mac = app / 'Contents/MacOS'
    mac.mkdir(parents=True)
    shutil.copytree(work/'Resources', app/'Contents/Resources')
    (app/'Contents/Info.plist').write_bytes(plistlib.dumps(info))
    # Some current command-line SDKs contain Swift compatibility libraries
    # only for the host CPU. The archive and distribution paths still require both slices.
    run('/usr/bin/xcrun', 'swiftc','-parse-as-library','-O','-target', platform.machine()+'-apple-macos11.0',
        '-module-cache-path',work/'ModuleCache', '-D','MAC_APP_STORE', '-framework','Cocoa',
        '-framework','WebKit', *SOURCES, '-o',mac/EXE)
    adhoc(app)
    return app

def adhoc(app):
    library = swift_compatibility(app/'Contents')
    if library:
        run('/usr/bin/codesign','--force','--sign','-', '--options','runtime',library)
    run('/usr/bin/codesign','--force','--sign','-', '--options','runtime','--entitlements',ENTITLEMENTS,app)

def xcode(work, project, team, bundle, build):
    """Archive with the active Xcode. For a signed build, export locally, never upload."""
    run('/usr/bin/xcodebuild', '-version')
    run('/usr/bin/xcrun', '--sdk', 'macosx', '--show-sdk-version')
    archive = work/'LetterStore.xcarchive'
    flags = [] if team else ['CODE_SIGNING_ALLOWED=NO']
    run('/usr/bin/xcodebuild', '-project', project, '-scheme', 'LetterStore', '-configuration', 'Release',
        '-derivedDataPath', work/'DerivedData', '-archivePath', archive,
        '-destination', 'generic/platform=macOS', 'archive', *flags)
    app = archive/'Products/Applications'/(NAME+'.app')
    if not team:
        adhoc(app)
        return app
    options = work/'ExportOptions.plist'
    options.write_bytes(plistlib.dumps(dict(method='app-store-connect', destination='export', teamID=team,
        signingStyle='automatic', manageAppVersionAndBuildNumber=False, uploadSymbols=False)))
    export = work/'Export'
    run('/usr/bin/xcodebuild', '-exportArchive', '-archivePath',archive,
        '-exportOptionsPlist',options,'-exportPath',export)
    pkgs = list(export.glob('*.pkg'))
    require(len(pkgs)==1,'Expected a single Mac App Store installer')
    signature = read('/usr/sbin/pkgutil','--check-signature',pkgs[0]).decode()
    require(re.search(r'3rd Party Mac Developer Installer: .*\('+team+r'\)',signature),
            'Installer is not signed by the selected distribution team')
    expanded = work/'Expanded'
    run('/usr/sbin/pkgutil','--expand-full',pkgs[0],expanded)
    apps = list(expanded.rglob('*.app'))
    require(len(apps)==1 and apps[0].name==NAME+'.app', 'Check the exported payload')
    check(apps[0], bundle, True, team, build)
    print('Signed export inspected locally. App Store Connect validation and review are still required.')
    return pkgs[0]

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['prepare','local','archive','distribution','verify','verify-signed'])
    parser.add_argument('--team',help='Apple team identifier only. This tool never reads a key file.')
    parser.add_argument('--bundle-id',default=BUNDLE)
    parser.add_argument('--build',default='19')
    parser.add_argument('--output',type=Path,help='Fresh working directory for this build')
    parser.add_argument('--app',type=Path)
    args = parser.parse_args()
    signed = args.mode in ('distribution','verify-signed')
    if signed or args.team is not None:
        require(args.team and re.fullmatch(r'[A-Z0-9]{10}',args.team), 'Select an authorized Apple Developer team')
    if args.team and not signed and args.mode!='prepare':
        parser.error('--team is reserved for the signed distribution path')
    if args.mode in ('verify','verify-signed'):
        require(args.app is not None, 'Select an existing application with --app')
        require(not args.app.is_symlink(), 'Expected a real application bundle')
        run(sys.executable, '-B', ROOT/'build.py','--macos','--app-store')
        check(args.app.resolve(), args.bundle_id, signed, args.team, args.build)
        return
    require(args.app is None, '--app may only be used for verification')
    work = (args.output or OUT/args.mode).resolve()
    require(not work.exists(), 'Choose a new --output directory. Previous build preserved.')
    info = prepare(work,args.build,args.bundle_id)
    import xcode_project
    project = xcode_project.create(work,info,SOURCES,RESOURCES,ENTITLEMENTS,args.team)
    if args.mode=='prepare':
        print(project)
        return
    result = local(work,info) if args.mode=='local' else xcode(work,project,args.team,args.bundle_id,args.build)
    if not signed:
        check(result,args.bundle_id,build=args.build,local_arch=platform.machine() if args.mode=='local' else None)
        print('Validation only. No Apple distribution identity and no store submission.')
    print(result)

if __name__=='__main__':
    main()
