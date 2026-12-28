"""Hosted proof that reuse is byte-identical and rejects stale or modified data."""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'packaging'))
from shared_editor import FILES, inspect, digest


def reject(root, expected, label):
    try:
        inspect(root, expected)
    except (ValueError, FileNotFoundError):
        print('Rejected:', label)
    else:
        raise AssertionError(label + ' was accepted')


def main():
    with tempfile.TemporaryDirectory() as temp:
        sample = Path(temp) / "digest-sample"
        for size in (0, 1, 1024 * 1024, 1024 * 1024 + 37):
            payload = (bytes(range(256)) * ((size + 255) // 256))[:size]
            sample.write_bytes(payload)
            assert digest(sample) == hashlib.sha256(payload).hexdigest(), size
    artifact = Path(os.environ['LETTER_SHARED_EDITOR_DIR'])
    expected = os.environ['LETTER_SHARED_EDITOR_MANIFEST_SHA']
    data = inspect(artifact, expected)
    clean_env = dict(os.environ)
    del clean_env['LETTER_SHARED_EDITOR_DIR']
    del clean_env['LETTER_SHARED_EDITOR_MANIFEST_SHA']
    for args, name in (([], 'portable/LetterAssistant.html'), (['--macos'], 'macos/LetterAssistant.html')):
        subprocess.run([sys.executable, 'build.py', *args], cwd=ROOT, env=clean_env, check=True)
        assert digest(FILES[name]) == data['files'][name]['sha256'], 'Original build differs: ' + name
        FILES[name].unlink()
        subprocess.run([sys.executable, 'build.py', *args], cwd=ROOT, check=True)
        assert digest(FILES[name]) == data['files'][name]['sha256'], 'Reused bytes differ: ' + name
        print('Original and verified reuse are byte-identical:', name, digest(FILES[name]))
    with tempfile.TemporaryDirectory() as temp:
        copy = Path(temp) / 'artifact'
        shutil.copytree(artifact, copy)
        file = copy / 'macos/LetterAssistant.html'
        with file.open('r+b') as stream:
            stream.seek(16)
            byte = stream.read(1)
            stream.seek(16)
            stream.write(bytes([byte[0] ^ 1]))
        reject(copy, expected, 'same-length payload tampering')
        shutil.copyfile(artifact / 'macos/LetterAssistant.html', file)
        manifest = copy / 'manifest.json'
        modified = json.loads(manifest.read_text(encoding='utf-8'))
        modified['identity']['attempt'] += '0'
        manifest.write_text(json.dumps(modified), encoding='utf-8')
        reject(copy, expected, 'tampered manifest')
        reject(copy, digest(manifest), 'wrong run attempt even with internally consistent manifest digest')
        shutil.copyfile(artifact / 'manifest.json', manifest)
        file.unlink()
        reject(copy, expected, 'missing variant')
    print('Shared editor artifact transport proof passed.')


if __name__ == '__main__':
    main()
