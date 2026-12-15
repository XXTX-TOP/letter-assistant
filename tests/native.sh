#!/bin/bash
set -euo pipefail
source "$(dirname "$0")/mac-test-env.sh"
cd "$(dirname "$0")/.."
base=$(mktemp -d "${TMPDIR:-/tmp}/letter-native.XXXXXXXX")
trap 'rm -rf "$base"' EXIT
swiftc -parse-as-library -O -target "$(uname -m)-apple-macos11.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/Updates.swift packaging/NativeMedia.swift tests/NativeMediaTest.swift -o "$base/MediaChecks"
"$base/MediaChecks" "$base"
python3 - "$base" <<'VERIFY'
from pathlib import Path
import struct, sys, zlib
for tag, size, modulus, guid in [('a',262145,251,'1E66E4F02C5743A5BFEC6071388A3391'),
                                 ('b',131073,239,'AC0D6E3042BC4016BCBA39401825992E')]:
    buf = (Path(sys.argv[1])/('synthetic-'+tag+'.deflate')).read_bytes()
    magic,length,crc,packed_crc,key = struct.unpack('<4sIII16s',buf[:32])
    assert magic == b'FDF1' and key == bytes.fromhex(guid)[::-1] and length == size
    assert zlib.crc32(buf[32:]) == packed_crc
    raw = bytearray(zlib.decompress(buf[32:],-15))
    assert zlib.crc32(raw) == crc
    for i in range(32):
        raw[i] ^= key[i%16]
    assert raw == bytes(i%modulus for i in range(size))
VERIFY
swiftc -parse-as-library -target "$(uname -m)-apple-macos11.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/NativeFiles.swift packaging/LayoutProof.swift tests/NativeFilesTest.swift -o "$base/WriteChecks"
"$base/WriteChecks"
swiftc -parse-as-library -target "$(uname -m)-apple-macos11.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/NativeFiles.swift packaging/LayoutProof.swift tests/NativeTransferTest.swift -o "$base/TransferChecks"
"$base/TransferChecks"
swiftc -parse-as-library -O -target "$(uname -m)-apple-macos11.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" \
  packaging/VaultStore.swift tests/VaultStoreTest.swift -o "$base/VaultChecks"
"$base/VaultChecks"
python3 tests/native.py "$base"
swiftc -parse-as-library -O -target "$(uname -m)-apple-macos11.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "$base/cache" -framework Cocoa -framework WebKit \
  "$base/main.swift" packaging/MacWorkspace.swift packaging/MacInspector.swift packaging/NativeHelp.swift packaging/WordAddin.swift packaging/Updates.swift packaging/NativeMedia.swift packaging/NativeFiles.swift packaging/LayoutProof.swift packaging/NativePeer.swift packaging/VaultStore.swift packaging/NativeVault.swift -o "$base/NativeQA"
node - "$base" <<'JS'
const p=require('./src/project.js'),fs=require('fs'),path=require('path');
const {kinds,codes}=require('./src/resident.js');
const notices=Object.fromEntries(kinds.map((kind,i)=>[codes[i],kind]));
for(const [key,kind] of Object.entries({...notices,ticket:'工作报事单',contract:'项目合同',incident:'突发事件处理记录表',progress:'工程进度记录表'})){
  const d=p.blank(kind);
  if(key==='ticket'){
    Object.assign(d.sheet,{subject:'示例报事单',place:'示例地点',issue:'核对现场，核对现场',impact:'使用体验'});
    d.marks={'sheet.issue':[[5,9,3,'FF0000']]};
  }
  fs.writeFileSync(path.join(process.argv[2],'input-'+key+'.json'),JSON.stringify(d));
}
JS
(cd "$base" && for key in ticket contract incident progress Lift Pest Pause Water Decor; do ./NativeQA "$key"; done)
python3 - "$base" <<'PY'
import sys
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
docs=list(Path(sys.argv[1]).glob('test-*.docx'))
assert len(docs)==9
for d in docs:
    with ZipFile(d) as z:
        assert z.testzip() is None
        assert not any(n.lower().startswith('word/fonts/') or n.lower().endswith('.odttf') for n in z.namelist())
        if 'word/fontTable.xml' in z.namelist():
            assert not any(e.tag.startswith(w+'embed') for e in ET.fromstring(z.read('word/fontTable.xml')).iter())
        doc=ET.fromstring(z.read('word/document.xml'))
        if d.stem=='test-ticket':
            colored=[r for r in doc.iter(w+'r') if r.find(f'./{w}rPr/{w}color[@{w}val="FF0000"]') is not None]
            assert len(colored)==1 and ''.join(colored[0].itertext())=='核对现场'
            assert all(colored[0].find(w+'rPr/'+w+name) is not None for name in ('b','u'))
print('Native WebKit DOCX/PDF integration passed on nine templates')
PY
