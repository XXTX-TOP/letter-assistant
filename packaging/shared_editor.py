"""Same-workflow editor artifact transport. No platform binaries or private data."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = {
    'portable/LetterAssistant.html': ROOT / 'dist/LetterAssistant.html',
    'macos/LetterAssistant.html': ROOT / 'dist/macos/LetterAssistant.html',
}


def digest(path):
    with path.open('rb') as stream:
        # macOS system Python before 3.11 lacks hashlib.file_digest.
        value = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(chunk)
        return value.hexdigest()


def identity():
    sha = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    if not re.fullmatch(r'[0-9a-f]{40}', sha) or sha != os.environ.get('GITHUB_SHA'):
        raise ValueError('Artifact source must match the exact runner checkout SHA')
    run = os.environ.get('GITHUB_RUN_ID', '')
    attempt = os.environ.get('GITHUB_RUN_ATTEMPT', '')
    if os.environ.get('GITHUB_ACTIONS') != 'true' or not run.isdecimal() or not attempt.isdecimal():
        raise ValueError('Artifact transport requires a GitHub Actions run and attempt')
    return {'source': sha, 'run': run, 'attempt': attempt}


def inspect(root, expected):
    if not re.fullmatch(r'[0-9a-f]{64}', expected or ''):
        raise ValueError('Missing trusted manifest SHA256 output')
    manifest = root / 'manifest.json'
    if root.is_symlink() or not root.is_dir() or manifest.is_symlink() or not manifest.is_file():
        raise ValueError('Missing artifact manifest')
    if manifest.stat().st_size > 16_384 or digest(manifest) != expected:
        raise ValueError('Artifact manifest digest mismatch')
    data = json.loads(manifest.read_text(encoding='utf-8'))
    if set(data) != {'schema', 'identity', 'files'} or data['schema'] != 1 or data['identity'] != identity():
        raise ValueError('Artifact source/run/attempt mismatch')
    if set(data['files']) != set(FILES):
        raise ValueError('Unexpected artifact file list')
    actual = set()
    for path in root.rglob('*'):
        if path.is_symlink():
            raise ValueError('Unexpected symlink in artifact')
        if path.is_file():
            actual.add(path.relative_to(root).as_posix())
    if actual != set(FILES) | {'manifest.json'}:
        raise ValueError('Unexpected or missing artifact file')
    for name in FILES:
        path = root / name
        record = data['files'][name]
        if (set(record) != {'size', 'sha256'} or path.stat().st_size != record['size']
                or digest(path) != record['sha256']):
            raise ValueError('Artifact payload mismatch: ' + name)
    return data


def produce(root):
    ident = identity()
    if any(name in os.environ for name in ('LETTER_SHARED_EDITOR_DIR', 'LETTER_SHARED_EDITOR_MANIFEST_SHA')):
        raise ValueError('Producer must build from sources, not another artifact')
    subprocess.run(['git', 'diff', '--quiet', 'HEAD', '--'], cwd=ROOT, check=True)
    root.mkdir(parents=True, exist_ok=False)
    for args in ([], ['--macos']):
        subprocess.run([sys.executable, str(ROOT / 'build.py'), *args], cwd=ROOT, check=True)
    data = {'schema': 1, 'identity': ident, 'files': {}}
    for name, source in FILES.items():
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        data['files'][name] = {'size': target.stat().st_size, 'sha256': digest(target)}
    subprocess.run(['git', 'diff', '--quiet', 'HEAD', '--'], cwd=ROOT, check=True)
    manifest = root / 'manifest.json'
    manifest.write_bytes((json.dumps(data, sort_keys=True, ensure_ascii=False) + '\n').encode('utf-8'))
    expected = digest(manifest)
    inspect(root, expected)
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as stream:
        stream.write('manifest-sha=' + expected + '\n')
    print('Built common editor variants once:', json.dumps(data, sort_keys=True))


def consume(args):
    """Called by build.py only when the workflow explicitly selects artifact reuse."""
    root = Path(os.environ['LETTER_SHARED_EDITOR_DIR'])
    expected = os.environ.get('LETTER_SHARED_EDITOR_MANIFEST_SHA')
    if args not in ([], ['--macos']):
        raise ValueError('No prebuilt editor variant for arguments: ' + str(args))
    data = inspect(root, expected)
    name = 'macos/LetterAssistant.html' if args else 'portable/LetterAssistant.html'
    dest = FILES[name]
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(root / name, dest)
    if digest(dest) != data['files'][name]['sha256']:
        raise ValueError('Copied editor digest mismatch')
    print('Verified shared editor artifact:', name, data['files'][name]['sha256'])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=('produce', 'verify'))
    parser.add_argument('root', type=Path)
    parser.add_argument('--manifest-sha')
    args = parser.parse_args()
    if args.mode == 'produce':
        produce(args.root)
    else:
        inspect(args.root, args.manifest_sha)
        print('Verified common artifact identity and both independent variant digests')


if __name__ == '__main__':
    main()
