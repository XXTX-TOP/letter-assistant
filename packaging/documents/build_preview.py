"""Opt-in local document preview. The production entry and Store package stay unchanged."""
import argparse
import importlib.util
import os
import platform
import plistlib
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TYPE = 'com.xxtx.letter-assistant.draft'
NAME = '文书助手 · 文稿预览'
ID = 'com.xxtx.letter-assistant.lab.documents'
EXE = 'DocumentPreview'


def run(*args, cwd=None):
    subprocess.run(args, cwd=cwd, check=True)


def prepare(out):
    # Never apply the connector patch in a shared checkout. Refuse a stale
    # context rather than skipping hooks while still producing an application.
    stage = out / 'source'
    stage.mkdir()
    archive = out / 'base.tar'
    run('git', 'archive', '--format=tar', '-o', archive, 'HEAD', cwd=ROOT)
    run('tar', '-xf', archive, '-C', stage)
    for patch in ('host.patch', 'webkit-photo-transport.patch'):
        run('git', 'apply', '--check', HERE / patch, cwd=stage)
        run('git', 'apply', HERE / patch, cwd=stage)
    spec = importlib.util.spec_from_file_location('store', stage / 'packaging/store/build_store.py')
    store = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(store)
    info = store.prepare(out, '1', ID)
    info.update(CFBundleExecutable=EXE, CFBundleName=NAME, CFBundleDisplayName=NAME,
                CFBundleDocumentTypes=[dict(CFBundleTypeName='工作文稿', CFBundleTypeRole='Editor',
                                            LSHandlerRank='Alternate', LSItemContentTypes=[TYPE],
                                            NSDocumentClass='LetterOfficeDocument')],
                UTExportedTypeDeclarations=[dict(UTTypeIdentifier=TYPE, UTTypeDescription='工作文稿',
                                                  UTTypeConformsTo=['public.json'],
                                                  UTTypeTagSpecification={'public.filename-extension':['letterdoc']})])
    grants = dict(store.DISTRIBUTION)
    grants['com.apple.security.print'] = True
    return info, grants, store.SOURCES


def require_hosted_fixture():
    if os.getenv('GITHUB_ACTIONS') != 'true' or os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
        raise SystemExit('Window checks require an isolated GitHub-hosted macOS runner. No app was built or launched.')


def build(out, identity, fixture=False):
    if fixture:
        require_hosted_fixture()
    info, grants, sources = prepare(out)
    if fixture:
        info['CFBundleIdentifier'] = ID + '.check.' + identity
        info['CFBundleDisplayName'] = '文稿隔离检查'
    app = out / (NAME + '.app')
    package = app / 'Contents'
    mac = package / 'MacOS'
    mac.mkdir(parents=True)
    resources = package / 'Resources'
    shutil.copytree(out / 'Resources', resources)
    for item in ['EditorSession.js', 'EditorFocus.js', 'EditorFocus.css']:
        shutil.copyfile(HERE / item, resources / item)
    (package / 'Info.plist').write_bytes(plistlib.dumps(info))
    permissions = out / 'Preview.entitlements'
    permissions.write_bytes(plistlib.dumps(grants))
    flags = ['-D','MAC_APP_STORE']
    if fixture:
        flags += ['-D','DOCUMENT_SESSION_FIXTURE']
        sources.append(ROOT / 'tests/documents/WindowCheck.swift')
        shutil.copyfile(ROOT / 'tests/documents/BodyCheck.js', resources / 'BodyCheck.js')
    run('/usr/bin/xcrun', 'swiftc', '-parse-as-library', '-target', platform.machine() + '-apple-macos11.0',
        '-module-cache-path', out.parent / 'DocModuleCache', '-framework', 'Cocoa', '-framework', 'WebKit',
        '-Onone' if fixture else '-O', *flags, *sources, *sorted(HERE.glob('*.swift')), '-o', mac / EXE)
    run('/usr/bin/plutil', '-lint', package / 'Info.plist')
    run('/usr/bin/codesign', '--force', '--sign', '-', '--options', 'runtime', '--entitlements', permissions, app)
    run('/usr/bin/codesign', '--verify', '--strict', '--deep', app)
    assert not any(p.suffix.lower() in {'.ttf','.ttc','.otf','.woff','.woff2'} for p in resources.rglob('*'))
    assert info['CFBundleSupportedPlatforms'] == ['MacOSX']
    return app


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--parent', type=Path, help='Private working directory outside the repository')
    parser.add_argument('--fixture', action='store_true', help='Isolated GitHub-hosted window check only, never distribute')
    options = parser.parse_args()
    if options.fixture:
        require_hosted_fixture()
    parent = options.parent or Path(tempfile.mkdtemp(prefix='document-preview-'))
    if not parent.is_dir() or ROOT == parent.resolve() or ROOT in parent.resolve().parents:
        parser.error('Select an existing private directory outside the checkout.')
    output = Path(tempfile.mkdtemp(prefix='work-', dir=parent)).resolve()
    print(build(output, output.name.replace('_','-'), options.fixture))
