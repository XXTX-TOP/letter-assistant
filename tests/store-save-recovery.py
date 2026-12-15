"""Run a single native save/retry probe, without presenting macOS UI."""
import argparse
import hashlib
import json
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
from xml.etree import ElementTree as ET
import zipfile


ROOT = Path(__file__).resolve().parents[1]
FIXTURES = {
    '草稿.json': '218db32e0fc1e73454b3706cd91eece48891c03968ba1e8f605933240aa1d8dc',
    'docx': '150773cd6028f2db9366d2bdd94a2d48f19b8d3cfab908384a39d48b072f3f69'
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures', type=Path, required=True, help='04-合成样例 from 373eec84')
    parser.add_argument('--candidate', type=Path, help='Optional review-only patch for the disposable source copy')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='StoreSave-') as path:
        base = Path(path).resolve()
        src = base/'packaging'
        src.mkdir()
        for ext, expected in FIXTURES.items():
            data = (args.fixtures/('清溪里照明巡查.'+ext)).read_bytes()
            if hashlib.sha256(data).hexdigest() != expected:
                raise SystemExit('Use the unchanged synthetic sample from 373eec84')
            (base/('示例.'+ext)).write_bytes(data)
        file = src/'NativeFiles.swift'
        shutil.copyfile(ROOT/'packaging'/file.name, file)
        if args.candidate:
            changes = args.candidate.resolve(strict=True)
            listing = subprocess.check_output(['git', 'apply', '--numstat', changes], cwd=base, text=True)
            if [line.split('\t')[-1] for line in listing.splitlines()] != ['packaging/NativeFiles.swift']:
                raise SystemExit('Expected only the proposed NativeFiles.swift change')
            subprocess.run(['git', 'apply', '--no-index', '--include=packaging/NativeFiles.swift', changes],
                           cwd=base, check=True)
        print('NativeFiles.swift candidate SHA-256', hashlib.sha256(file.read_bytes()).hexdigest(), flush=True)
        files = [ROOT/'packaging'/(name+'.swift') for name in ('LayoutProof','VaultStore','StoreFolderAccess')]
        tool = base/'LocalSave'
        subprocess.run(['swiftc', '-target', platform.machine()+'-apple-macos11.0', '-parse-as-library',
                        '-D', 'MAC_APP_STORE', '-D', 'STORE_SAVE_RECOVERY_TEST',
                        '-module-cache-path', base/'cache', '-framework', 'Cocoa', '-framework', 'WebKit',
                        *files, file, ROOT/'tests/StoreSaveRecovery.swift', '-o', tool], check=True, timeout=120)
        subprocess.run([tool, base], check=True, timeout=25)
        local = base/'Local'
        draft = json.loads((local/'示例.草稿.json').read_text(encoding='utf-8'))
        with zipfile.ZipFile(local/'示例.docx') as package:
            if package.testzip() is not None:
                raise SystemExit('Damaged local copy')
            xml = ET.fromstring(package.read('word/document.xml'))
            body = ''.join(xml.itertext())
            if not all(field in body for field in (draft['subject'], *draft['body'].splitlines(), draft['closing'])):
                raise SystemExit('Recovered DOCX differs from the draft')
        print('LA02 local retry confirmed in Word XML and draft JSON. No actual picker or iCloud account used.')


if __name__ == '__main__':
    main()
