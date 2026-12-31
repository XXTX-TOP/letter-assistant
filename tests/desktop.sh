#!/bin/bash
set -euo pipefail
source "$(dirname "$0")/mac-test-env.sh"
cd "$(dirname "$0")/.."
if [[ "$(sw_vers -productVersion | cut -d. -f1)" -lt 26 ]]; then
  echo 'Native inspector needs macOS 26 or newer'
  exit 2
fi
base=$(mktemp -d "${TMPDIR:-/tmp}/letter-desktop.XXXXXXXX")
trap 'rm -rf "$base"' EXIT
swiftc -parse-as-library -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" \
  packaging/MacWorkspace.swift packaging/WorkspaceLabels.swift packaging/MacInspector.swift tests/MacWorkspacePaletteTest.swift -o "$base/PaletteQA"
"$base/PaletteQA"
python3 build.py --macos
python3 tests/native.py "$base" desktop
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  packaging/DocumentCenter.swift packaging/DocumentCenterFiles.swift packaging/MacCenterHost.swift \
  packaging/NativeSpotlight.swift \
  packaging/NativeBodyDelta.swift packaging/NativeBodyInput.swift packaging/NativeBodyBridge.swift packaging/NativeFormControl.swift packaging/NativeFormBridge.swift \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  "$base/main.swift" packaging/MacWorkspace.swift packaging/WorkspaceLabels.swift packaging/MacInspector.swift packaging/NativeHelp.swift packaging/WordAddin.swift packaging/Updates.swift packaging/NativeMedia.swift packaging/NativeFiles.swift packaging/LayoutProof.swift packaging/NativePeer.swift packaging/VaultStore.swift packaging/NativeVault.swift packaging/NativeQuickLook.swift packaging/NativeAI.swift packaging/NativeThumbnails.swift packaging/NativeFileIntegrity.swift packaging/NativeLanguage.swift packaging/NativeSpeech.swift packaging/NativeDocKind.swift packaging/NativeModelManager.swift packaging/NativeSemanticCompletion.swift packaging/OFDReader.swift packaging/NativePDFReview.swift packaging/NativeOfficeLinks.swift packaging/NativeFilingSQLite.swift -lsqlite3 -o "$base/DesktopQA"
(cd "$base" && ./DesktopQA desktop)
cp "$base/sidebar-dark.png" "$RUNNER_TEMP/sidebar-dark.png"
python3 - "$base" <<'PY'
import json,sys
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
base=Path(sys.argv[1])
assert (base/'desktop.pdf').read_bytes().startswith(b'%PDF')
d=json.loads((base/'desktop.json').read_text())
assert d['marks']['body'][0][:4]==[1,5,3,'FF0000'] and d['footerMode']=='high'
assert d['typography']['title']=='fang'
w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
for name,here,other in [('desktop','复核现场','查验现场'),('edited','查验现场','复核现场')]:
    with ZipFile(base/(name+'.docx')) as z:
        assert z.testzip() is None
        text=''.join(ET.fromstring(z.read('word/document.xml')).itertext())
        assert here in text and other not in text
        table = ET.fromstring(z.read('word/fontTable.xml'))
        embedded = {f.get(w+'name'):f.find(w+'embedRegular') for f in table if f.find(w+'embedRegular') is not None}
        assert 'Letter Fang' in embedded and '仿宋_GB2312' not in embedded
        entry=embedded['Letter Fang']
        key=bytes.fromhex(entry.get(w+'fontKey').strip('{}').replace('-',''))[::-1]
        data=bytearray(z.read('word/fonts/font1.odttf'))
        for i in range(32):
            data[i]^=key[i%16]
        assert data==Path('fonts/LetterFang.ttf').read_bytes()
print('Verified the embedded OFL fallback in the saved Word and edited copy')
print('Original file and modified copy verified independently')
assert (base/'interview.pdf').read_bytes().startswith(b'%PDF')
with ZipFile(base/'interview.docx') as z:
    assert z.testzip() is None
    root=ET.fromstring(z.read('word/document.xml'))
    text=''.join(root.itertext())
    # The running title repeats through the default header, outside the body.
    ns='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
    header=root.find('.//'+w+'headerReference[@'+w+'type="default"]')
    assert header is not None
    rels=ET.fromstring(z.read('word/_rels/document.xml.rels'))
    assert any(r.get('Id')==header.get(ns+'id') and r.get('Target')=='header1.xml'
               and r.get('Type','').endswith('/header') for r in rels)
    title=''.join(ET.fromstring(z.read('word/header1.xml')).itertext())
    assert '示范项目约谈记录表' in title
    for expected in ('示范项目','服务记录核对','样例单位甲','样例单位乙','2024年2月29日','09:20',
                     '核对巡查记录单','提交记录单供核对','提交复查资料','2024年3月1日'):
        assert expected in text, expected
    assert text.count('被约谈方（签字或盖章）')==1
    assert '请复核现场并反馈' not in text
print('Verified the exported interview DOCX independently of stored draft metadata')
PY
