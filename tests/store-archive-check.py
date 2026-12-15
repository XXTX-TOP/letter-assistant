"""Read-only preflight for a trusted, ad hoc Universal Mac Store validation archive."""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import plistlib
import re
import stat
import subprocess
import sys
import tempfile
import unicodedata
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/'packaging/store'), str(ROOT/'packaging')]
import build_store as store
import store_assets

ARCHES = {'arm64', 'x86_64'}
ARCHIVE = 'LetterStore.xcarchive'
APP = 'Applications/'+store.NAME+'.app'
UPDATER = ('UpdateMenu', '检查更新', '自动更新', 'update-ed25519.pub', 'SUFeedURL',
           'Sparkle.framework', 'api.github.com/repos/', 'gh release download', 'releases/latest')


def check(ok, why):
    if not ok:
        raise ValueError(why)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unpack(data, dest):
    # The CI ZIP may contain UTF-8 names without the EFS bit. Decode and
    # validate the very same paths we will create. Never follow ZIP links.
    seen = set()
    with zipfile.ZipFile(io.BytesIO(data)) as source:
        entries = source.infolist()
        check(len(entries) <= 160 and sum(x.file_size for x in entries) <= 256*1024*1024,
              'Archive exceeds the validation budget')
        for entry in entries:
            name = entry.orig_filename
            if not entry.flag_bits & 0x800:
                name = name.encode('cp437').decode('utf-8')
            key = unicodedata.normalize('NFC', name.rstrip('/')).casefold()
            parts = PurePosixPath(name).parts
            check(parts and parts[0] == ARCHIVE and key not in seen and '\\' not in name and
                  '..' not in parts and '\x00' not in name and '/'.join(parts) == name.rstrip('/') and
                  not entry.flag_bits & 1, 'Invalid or repeated archive member')
            seen.add(key)
            mode = entry.external_attr >> 16
            check((stat.S_ISDIR(mode) if entry.is_dir() else stat.S_ISREG(mode)),
                  'Unexpected archive member type')
            out = dest.joinpath(*parts)
            if entry.is_dir():
                out.mkdir(exist_ok=True, parents=True)
            else:
                out.parent.mkdir(exist_ok=True, parents=True)
                with out.open('xb') as handle:
                    handle.write(source.read(entry))
                out.chmod(0o755 if mode & 0o111 else 0o644)
    return dest/ARCHIVE


def project_inputs(project, manifest, build):
    # An independently distributed source project must match all hosted
    # inputs and the Swift files in this checkout. No rebuild or install.
    names = {'Info.plist', 'Store.entitlements', 'LetterStore.xcodeproj/project.pbxproj',
             'LetterStore.xcodeproj/xcshareddata/xcschemes/LetterStore.xcscheme'}
    names.update('Sources/'+src.name for src in store.SOURCES)
    names.update('Resources/'+name for name in store.RESOURCES)
    actual = list(project.rglob('*'))
    check(not project.is_symlink() and not any(x.is_symlink() for x in actual) and
          {p.relative_to(project).as_posix() for p in actual if p.is_file()} == names,
          'Unexpected files in the signing project')
    entries = {}
    for row in manifest.read_text('utf-8').splitlines():
        digest, sep, name = row.partition('  ')
        check(sep and name in names and name not in entries and re.fullmatch('[0-9a-f]{64}', digest),
              'Invalid or duplicate project input')
        check(sha((project/name).read_bytes()) == digest, 'Project input changed: '+name)
        entries[name] = digest
    check(set(entries) == names, 'Incomplete project checksum list')
    for src in store.SOURCES:
        check(src.read_bytes() == (project/'Sources'/src.name).read_bytes(),
              'Store source does not match this project: '+src.name)
    check(plistlib.loads((project/'Store.entitlements').read_bytes()) == store.DISTRIBUTION,
          'Project entitlement mismatch')
    config = plistlib.loads((project/'LetterStore.xcodeproj/project.pbxproj').read_bytes())
    targets = [obj['buildSettings'] for obj in config['objects'].values()
               if obj.get('isa') == 'XCBuildConfiguration' and 'PRODUCT_BUNDLE_IDENTIFIER' in obj['buildSettings']]
    expected = dict(SWIFT_ACTIVE_COMPILATION_CONDITIONS='MAC_APP_STORE',
                    PRODUCT_BUNDLE_IDENTIFIER=store.BUNDLE, MARKETING_VERSION=store.VERSION,
                    CURRENT_PROJECT_VERSION=build, ENABLE_APP_SANDBOX='YES', ENABLE_HARDENED_RUNTIME='YES',
                    CODE_SIGN_ENTITLEMENTS='Store.entitlements', EXECUTABLE_NAME=store.EXE)
    check(targets and all(not s.get('DEVELOPMENT_TEAM') and all(s.get(k) == v for k, v in expected.items())
                          for s in targets), 'Unexpected build target, version or team')
    return len(entries)


def editor_assets(html):
    store_assets.verify(html)
    check('data-channel="app-store"' in html and '自定义页眉标识' in html, 'Wrong editor channel')
    check(not any(value in html for value in UPDATER), 'Updater found in editor')
    # No opaque images or embedded typefaces outside declared data.
    program = base64.b64encode((ROOT/'src/vendor/harfbuzz-subset.wasm').read_bytes()).decode()
    mask = json.loads((ROOT/'src/extra.json').read_text('utf-8'))['masks']
    check(sorted(re.findall(r'[A-Za-z0-9+/]{300,}={0,2}', html)) == sorted([program, mask, mask]),
          'Unrecognized editor payload')


def check_exclusions(editor):
    # Negative controls use in-memory copies only. A missing or weakened check
    # must fail even when the archive currently happens to be clean.
    text = editor.read_text('utf-8')
    rejected = []
    for name, trial, reason in [
        ('updater', text+'<!--UpdateMenu-->', 'Updater found'),
        ('brand', text+'<!--%%BRAND%%-->', 'Unexpected store content'),
        ('embedded-image', text+'<!--data:image/png;base64,'+'A'*48+'-->', 'Unexpected built-in image'),
        ('remote-access', text.replace('connect-src letterfont: letterfile:;', 'connect-src https:;', 1),
         'content security policy')
    ]:
        try:
            editor_assets(trial)
        except ValueError as error:
            check(reason in str(error), 'Unexpected rejection for '+name)
            rejected.append(name)
        else:
            raise ValueError('Missed a forbidden '+name)
    return rejected


def binary_ids(path):
    listing = store.read('/usr/bin/xcrun', 'dwarfdump', '--uuid', path).decode()
    pairs = re.findall(r'^UUID: ([0-9a-fA-F-]{36}) \(([^)]+)\) ', listing, re.M)
    check(len(pairs) == 2 and {arch for _, arch in pairs} == ARCHES, 'Missing architecture or UUID')
    return {arch:uid for uid, arch in pairs}


def verify_archive(archive, build):
    props = plistlib.loads((archive/'Info.plist').read_bytes())['ApplicationProperties']
    check(props.get('ApplicationPath') == APP and props.get('CFBundleIdentifier') == store.BUNDLE
          and props.get('CFBundleShortVersionString') == store.VERSION and props.get('CFBundleVersion') == build
          and sorted(props['Architectures']) == sorted(ARCHES) and not props.get('Team')
          and not props.get('SigningIdentity'), 'Expected the ad hoc Store archive, version and build')
    app = archive/'Products'/APP
    contents = app/'Contents'
    symbols = archive/'dSYMs'/(app.name+'.dSYM')
    aux = {'Info.plist', 'SwiftSupport/macosx/libswift_Concurrency.dylib',
           'dSYMs/'+symbols.name+'/Contents/Info.plist',
           'dSYMs/'+symbols.name+'/Contents/Resources/DWARF/'+store.EXE}
    aux.update('dSYMs/'+symbols.name+'/Contents/Resources/Relocations/'+arch+'/'+store.EXE+'.yml'
               for arch in ('aarch64','x86_64'))
    check(all(app in p.parents or p.relative_to(archive).as_posix() in aux
              for p in archive.rglob('*') if p.is_file()), 'Unexpected file outside the app')
    check(not (contents/'embedded.provisionprofile').exists() and
          {p.name for p in (contents/'_CodeSignature').iterdir()} == {'CodeResources'},
          'Unexpected provisioning or signing content')
    # Reuse the production checks for the exact resource set and bytes,
    # permissions, architectures, hardened runtime, platform, policy URLs,
    # forbidden helpers and one permitted Swift compatibility library.
    store.check(app, store.BUNDLE, build=build)
    binary = contents/'MacOS'/store.EXE
    ids = binary_ids(binary)
    check(ids == binary_ids(symbols), 'Debug-symbol UUID mismatch')
    info = plistlib.loads((contents/'Info.plist').read_bytes())
    check(not any(key.startswith('SU') for key in info), 'Updater settings in Info.plist')
    payload = binary.read_bytes()
    check(not any(t.encode(encoding) in payload for t in (*UPDATER, *store_assets.FORBIDDEN)
                  for encoding in ('utf-8','utf-16le')), 'Private assets or updater in the executable')
    for arch in sorted(ARCHES):
        details = subprocess.check_output(['/usr/bin/codesign','-dvv','--arch',arch,app],
                                          stderr=subprocess.STDOUT).decode()
        check('Signature=adhoc' in details and 'TeamIdentifier=not set' in details,
              'This check requires ad hoc signing only')
        linkage = store.read('/usr/bin/otool','-arch',arch,'-L',binary).decode().splitlines()[1:]
        libs = [line.strip().split(' (compatibility')[0] for line in linkage if line.strip()]
        check(libs and all(lib.startswith(('/System/Library/','/usr/lib/'))
                           or lib=='@rpath/libswift_Concurrency.dylib' for lib in libs),
              'Unexpected linked library on '+arch)
    editor = contents/'Resources/LetterAssistant.html'
    editor_assets(editor.read_text('utf-8'))
    return editor, ids


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path, help='LetterStore-validation.xcarchive.zip')
    parser.add_argument('--sha256', required=True, help='Trusted SHA-256 of the inner archive ZIP')
    parser.add_argument('--project', type=Path, required=True, help='Matching unsigned Xcode source directory')
    parser.add_argument('--inputs', type=Path, required=True, help='Matching Store-inputs.sha256')
    parser.add_argument('--build', required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--static-only', action='store_true', help='Skip the editor probe and report it as untested')
    mode.add_argument('--headless-shell', type=Path, help='Path to an existing standalone chrome-headless-shell')
    parser.add_argument('--report', type=Path, help='Optional new JSON evidence file')
    args = parser.parse_args()
    check(sys.platform == 'darwin', 'Requires macOS command line tools')
    check(not args.report or not args.report.exists(), 'Select a new report filename')
    check(args.archive.is_file() and args.archive.stat().st_size <= 96*1024*1024, 'Unexpected archive size')
    data = args.archive.read_bytes()
    check(sha(data) == args.sha256, 'Archive checksum mismatch')
    count = project_inputs(args.project, args.inputs, args.build)
    store.OUT = args.project.resolve()/'Resources'
    report = dict(version=store.VERSION, build=args.build, archiveSHA256=args.sha256,
                  inputCount=count, signing='adhoc', editor='not_run',
                  nativeLaunch='not_run', nativePanels='not_run', storeDistribution='not_run')
    with tempfile.TemporaryDirectory(prefix='Letter-archive-') as tmp:
        dest = Path(tmp).resolve()
        editor, ids = verify_archive(unpack(data, dest), args.build)
        report.update(uuids=ids, package='passed', editorSHA256=sha(editor.read_bytes()),
                      rejectedProbes=check_exclusions(editor))
        if args.headless_shell:
            shell = args.headless_shell.resolve(strict=True)
            check(shell.name in ('chrome-headless-shell', 'headless_shell'), 'Requires an actual headless shell')
            command = ['node', ROOT/'tests/store-archive-letter.cjs', shell, editor, report['editorSHA256']]
            raw = subprocess.check_output(command, cwd=dest, text=True, timeout=75)
            result = json.loads(raw)
            check(result.get('letterRoundTrip') is True, 'No completed editor round trip')
            report['editor'] = result
    serialized = json.dumps(report, sort_keys=True, indent=2, ensure_ascii=False)
    if args.report:
        with args.report.open('x', encoding='utf-8') as file:
            file.write(serialized+'\n')
    print(serialized)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, zipfile.BadZipFile, subprocess.SubprocessError) as error:
        raise SystemExit('Archive check failed: '+str(error))
