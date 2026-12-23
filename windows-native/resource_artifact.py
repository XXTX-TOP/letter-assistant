"""Transport architecture-neutral Windows resource inputs within one CI run."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'dist/windows-native'
FILES = {
    'shared.js', 'version.h', 'help.txt', 'LetterFang.deflate', 'Song.deflate',
    'LetterFang.ttf.metrics', 'Song.ttf.metrics', 'app.ico', 'native.rc',
    'application.manifest', 'Licenses.txt',
} | {f'resource{n}.bin' for n in range(100, 114)}
ENV_DIR = 'LETTER_NATIVE_RESOURCE_DIR'
ENV_SHA = 'LETTER_NATIVE_RESOURCE_MANIFEST_SHA'


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def identity():
    sha = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    run, attempt = os.environ.get('GITHUB_RUN_ID', ''), os.environ.get('GITHUB_RUN_ATTEMPT', '')
    if (os.name != 'nt' or os.environ.get('GITHUB_ACTIONS') != 'true'
            or not re.fullmatch(r'[0-9a-f]{40}', sha) or sha != os.environ.get('GITHUB_SHA')
            or not run.isdecimal() or not attempt.isdecimal()):
        raise ValueError('Native resource artifact requires exact Windows CI source, run and attempt')
    # bundle.py uses Windows newline semantics and zlib. Keep producers and
    # consumers on exactly the same generator runtime, not merely a similar OS.
    return {'source': sha, 'run': run, 'attempt': attempt,
            'python': list(sys.version_info[:3]), 'zlib': zlib.ZLIB_RUNTIME_VERSION}


def inspect(root, expected):
    if not re.fullmatch(r'[0-9a-f]{64}', expected or ''):
        raise ValueError('Missing trusted resource manifest SHA256')
    manifest = root / 'manifest.json'
    if root.is_symlink() or not root.is_dir() or manifest.is_symlink() or not manifest.is_file():
        raise ValueError('Missing resource artifact manifest')
    if manifest.stat().st_size > 32_768 or digest(manifest) != expected:
        raise ValueError('Resource manifest digest mismatch')
    data = json.loads(manifest.read_text(encoding='utf-8'))
    if set(data) != {'schema', 'identity', 'files'} or data['schema'] != 1 or data['identity'] != identity():
        raise ValueError('Resource artifact source/run/attempt/toolchain mismatch')
    if set(data['files']) != FILES or {p.name for p in root.iterdir()} != FILES | {'manifest.json'}:
        raise ValueError('Unexpected or missing resource inputs')
    for name in FILES:
        path, record = root / name, data['files'][name]
        if (path.is_symlink() or not path.is_file() or set(record) != {'sha256', 'size'}
                or path.stat().st_size != record['size'] or digest(path) != record['sha256']):
            raise ValueError('Resource payload mismatch: ' + name)
    return data


def produce(root):
    ident = identity()
    if ENV_DIR in os.environ or ENV_SHA in os.environ:
        raise ValueError('Resource producer must generate from source')
    subprocess.run(['git', 'diff', '--quiet', 'HEAD', '--'], cwd=ROOT, check=True)
    root.mkdir(parents=True, exist_ok=False)
    subprocess.run([sys.executable, 'windows-native/vendor.py'], cwd=ROOT, check=True)
    subprocess.run([sys.executable, 'windows-native/bundle.py'], cwd=ROOT, check=True)
    data = {'schema': 1, 'identity': ident, 'files': {}}
    for name in sorted(FILES):
        path = root / name
        shutil.copyfile(OUT / name, path)
        data['files'][name] = {'size': path.stat().st_size, 'sha256': digest(path)}
    subprocess.run(['git', 'diff', '--quiet', 'HEAD', '--'], cwd=ROOT, check=True)
    manifest = root / 'manifest.json'
    manifest.write_bytes((json.dumps(data, sort_keys=True) + '\n').encode('utf-8'))
    expected = digest(manifest)
    inspect(root, expected)
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as stream:
        stream.write('manifest-sha=' + expected + '\n')
    print('Generated native resource inputs once:', json.dumps(data, sort_keys=True))


def consume():
    """Called from bundle.py only when a verified CI resource artifact is selected."""
    if ENV_DIR not in os.environ:
        raise ValueError('Missing native resource artifact directory')
    root = Path(os.environ[ENV_DIR])
    data = inspect(root, os.environ.get(ENV_SHA))
    # A dirty checkout must never silently consume exact-commit resources.
    # The synthetic template-edit check explicitly disables reuse.
    subprocess.run(['git', 'diff', '--quiet', 'HEAD', '--'], cwd=ROOT, check=True)
    OUT.mkdir(parents=True, exist_ok=True)
    for name in sorted(FILES):
        dest = OUT / name
        shutil.copyfile(root / name, dest)
        if digest(dest) != data['files'][name]['sha256']:
            raise ValueError('Copied native resource digest mismatch: ' + name)
    print('Verified and reused', len(FILES), 'native resource inputs:', data['files']['resource100.bin']['sha256'])


def rejected(root, expected, label):
    try:
        inspect(root, expected)
    except (ValueError, FileNotFoundError):
        print('Rejected:', label)
    else:
        raise AssertionError(label + ' accepted')


def proof():
    root = Path(os.environ[ENV_DIR])
    expected = os.environ[ENV_SHA]
    data = inspect(root, expected)
    clean = dict(os.environ)
    del clean[ENV_DIR]
    del clean[ENV_SHA]
    # The actual architecture build already consumed the artifact. Rebuild the
    # original generator independently and compare every input byte-for-byte.
    subprocess.run([sys.executable, 'windows-native/bundle.py'], cwd=ROOT, env=clean, check=True)
    for name, record in data['files'].items():
        if digest(OUT / name) != record['sha256']:
            raise ValueError('Independent resource generation differs: ' + name)
    with tempfile.TemporaryDirectory() as temp:
        copied = Path(temp) / 'artifact'
        shutil.copytree(root, copied)
        file = copied / 'resource100.bin'
        with file.open('r+b') as stream:
            before = stream.read(1)
            stream.seek(0)
            stream.write(bytes([before[0] ^ 1]))
        rejected(copied, expected, 'same-length resource mutation')
        shutil.copyfile(root / file.name, file)
        manifest = copied / 'manifest.json'
        altered = json.loads(manifest.read_text(encoding='utf-8'))
        altered['identity']['attempt'] += '0'
        manifest.write_text(json.dumps(altered), encoding='utf-8')
        rejected(copied, expected, 'manifest mutation')
        rejected(copied, digest(manifest), 'stale attempt')
        shutil.copyfile(root / manifest.name, manifest)
        file.unlink()
        rejected(copied, expected, 'missing resource')
    # Restore verified bytes once more so every subsequent test uses the artifact.
    consume()
    print('Independent original generation is byte-identical across', len(FILES), 'resource inputs.')


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('mode', choices=('produce', 'verify', 'proof'))
    args.add_argument('root', type=Path, nargs='?')
    args.add_argument('--manifest-sha')
    a = args.parse_args()
    if a.mode == 'produce':
        produce(a.root)
    elif a.mode == 'verify':
        inspect(a.root, a.manifest_sha)
    else:
        proof()
