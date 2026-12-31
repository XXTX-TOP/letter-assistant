#!/bin/bash
set -euo pipefail
source "$(dirname "$0")/mac-test-env.sh"
cd "$(dirname "$0")/.."
base=$(mktemp -d "${TMPDIR:-/tmp}/letter-native.XXXXXXXX")
trap 'rm -rf "$base"' EXIT
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa \
  packaging/NativeFileIntegrity.swift tests/NativeFileIntegrityTest.swift -o "$base/IntegrityChecks"
"$base/IntegrityChecks"

swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" \
  packaging/DocumentCenter.swift tests/document-center/NativeCenterCheck.swift -o "$base/CenterChecks"
"$base/CenterChecks"
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" \
  packaging/DocumentCenterFiles.swift tests/document-center/NativeFileCheck.swift -o "$base/CenterFileChecks"
"$base/CenterFileChecks"
python3 -B tests/document-center/NativePickerHandoff.py

if [[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 14 ]]; then
  bash tests/mac-perf/form-controls.sh
fi

python3 -B tests/doc-kind-model.py
python3 -B packaging/doc_kind_model.py "$base/DocKindModel.mlmodel"
xcrun coremlcompiler compile "$base/DocKindModel.mlmodel" "$base"
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework CoreML -framework Accelerate \
  packaging/NativeDocKind.swift tests/NativeDocKindTest.swift -o "$base/DocKindChecks"
"$base/DocKindChecks" packaging/DocKindModel.json "$base/DocKindModel.mlmodelc"
# The real system Quick Look service needs the same app-bundle context as
# the shipped App. Run the fixture as a separate signed, synthetic-only bundle.
thumbapp="$base/ThumbnailChecks.app"
mkdir -p "$thumbapp/Contents/MacOS"
cat > "$thumbapp/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>ThumbnailChecks</string>
<key>CFBundleIdentifier</key><string>com.xxtx.letter-assistant.thumbnail-fixture</string>
<key>CFBundleName</key><string>ThumbnailChecks</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>LSMinimumSystemVersion</key><string>11.0</string>
</dict></plist>
PLIST
plutil -lint "$thumbapp/Contents/Info.plist"
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit -framework QuickLookThumbnailing \
  packaging/Updates.swift packaging/NativeMedia.swift packaging/NativeThumbnails.swift tests/NativeThumbnailsTest.swift -o "$thumbapp/Contents/MacOS/ThumbnailChecks"
codesign --force --sign - "$thumbapp"
codesign --verify --strict "$thumbapp"
"$thumbapp/Contents/MacOS/ThumbnailChecks"
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework Quartz \
  packaging/NativeQuickLook.swift tests/NativeQuickLookTest.swift -o "$base/QuickLookChecks"
"$base/QuickLookChecks"
swiftc -parse-as-library -O -target "$(uname -m)-apple-macos26.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/Updates.swift packaging/NativeMedia.swift tests/NativeMediaTest.swift -o "$base/MediaChecks"
"$base/MediaChecks" "$base"
python3 packaging/font_payload.py "$base" --verify
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/NativeFiles.swift packaging/LayoutProof.swift tests/NativeFilesTest.swift -o "$base/WriteChecks"
"$base/WriteChecks"
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/NativeFiles.swift packaging/LayoutProof.swift tests/NativeTransferTest.swift -o "$base/TransferChecks"
"$base/TransferChecks"
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/NativeFiles.swift packaging/LayoutProof.swift tests/NativeWorkbenchCopyTest.swift -o "$base/WorkbenchCopyChecks"
"$base/WorkbenchCopyChecks"
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" \
  -framework Cocoa -framework WebKit -framework PDFKit -lz \
  packaging/NativeFiles.swift packaging/LayoutProof.swift packaging/DocumentCenter.swift \
  packaging/DocumentCenterFiles.swift packaging/MacCenterHost.swift tests/document-center/NativeWorkbenchHost.swift \
  -o "$base/WorkbenchHostChecks"
"$base/WorkbenchHostChecks"
swiftc -parse-as-library -O -target "$(uname -m)-apple-macos26.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" \
  packaging/VaultStore.swift tests/VaultStoreTest.swift -o "$base/VaultChecks"
"$base/VaultChecks"
# A local confirmation must not acquire download permission if the runtime disappears.
swiftc -parse-as-library -D LETTER_DISABLE_FOUNDATION_MODELS -target "$(uname -m)-apple-macos26.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/NativeAI.swift packaging/NativeModelManager.swift tests/ModelRuntimeConsentTest.swift -o "$base/ConsentChecks"
"$base/ConsentChecks"
# Compile the real adapter on the current SDK plus its older-SDK fallback.
for mode in normal disabled; do
  flags=()
  if [[ "$mode" == disabled ]]; then flags=(-D LETTER_DISABLE_FOUNDATION_MODELS); fi
  swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
    ${flags[@]+"${flags[@]}"} -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
    packaging/NativeAI.swift tests/NativeAITest.swift -o "$base/AIChecks"
  "$base/AIChecks"
done
swiftc -O -parse-as-library -D LETTER_DISABLE_FOUNDATION_MODELS -target "$(uname -m)-apple-macos26.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/NativeAI.swift tests/NativeFunctionPolicyTest.swift -o "$base/FunctionPolicyChecks"
"$base/FunctionPolicyChecks" tests/route-policy-90.json
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/NativeAI.swift tests/NativeFunctionDispatchTest.swift -o "$base/FunctionDispatchChecks"
"$base/FunctionDispatchChecks"
# Registry and sheet checks use synthetic entries, without touching the live index.
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" -D LETTER_TEST_FIXTURES \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework CoreSpotlight \
  packaging/NativeSpotlight.swift tests/NativeSpotlightTest.swift -o "$base/SpotlightRegistryChecks"
"$base/SpotlightRegistryChecks"
# Same-file private access for the receipt fixture only. Both inputs stay unchanged.
cat packaging/NativeSemanticCompletion.swift tests/NativeSemanticCompletionTest.swift > "$base/SemanticChecks.swift"
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" -D LETTER_SEMANTIC_RECEIPTS \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit \
  packaging/NativeAI.swift "$base/SemanticChecks.swift" -o "$base/SemanticCompletionChecks"
"$base/SemanticCompletionChecks" local_ai -localAI.semanticComposition NO
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework PDFKit \
  packaging/NativePDFReview.swift tests/NativePDFReviewTest.swift -o "$base/PDFReviewChecks"
"$base/PDFReviewChecks"
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework Cocoa -framework WebKit -framework PDFKit -framework ImageIO \
  packaging/NativeOfficeLinks.swift packaging/NativeFiles.swift packaging/LayoutProof.swift tests/NativeOfficeLinksTest.swift -o "$base/OfficeLinksChecks"
"$base/OfficeLinksChecks"
python3 tests/native.py "$base"
swiftc -parse-as-library -target "$(uname -m)-apple-macos26.0" \
  -D LETTER_TEST_FIXTURES -module-cache-path "${LETTER_SWIFT_CACHE:-$base/cache}" -framework WebKit -lsqlite3 \
  packaging/NativeFilingSQLite.swift tests/NativeFilingSQLiteTest.swift -o "$base/FilingSQLiteChecks"
"$base/FilingSQLiteChecks"
swiftc -parse-as-library -O -target "$(uname -m)-apple-macos26.0" \
  packaging/DocumentCenter.swift packaging/DocumentCenterFiles.swift packaging/MacCenterHost.swift \
  packaging/NativeSpotlight.swift \
  packaging/NativeBodyDelta.swift packaging/NativeBodyInput.swift packaging/NativeBodyBridge.swift packaging/NativeFormControl.swift packaging/NativeFormBridge.swift \
  -D LETTER_TEST_FIXTURES -module-cache-path "$base/cache" -framework Cocoa -framework WebKit \
  "$base/main.swift" packaging/MacWorkspace.swift packaging/WorkspaceLabels.swift packaging/MacInspector.swift packaging/NativeHelp.swift packaging/WordAddin.swift packaging/Updates.swift packaging/NativeMedia.swift packaging/NativeFiles.swift packaging/LayoutProof.swift packaging/NativePeer.swift packaging/VaultStore.swift packaging/NativeVault.swift packaging/NativeQuickLook.swift packaging/NativeAI.swift packaging/NativeThumbnails.swift packaging/NativeFileIntegrity.swift packaging/NativeLanguage.swift packaging/NativeSpeech.swift packaging/NativeDocKind.swift packaging/NativeModelManager.swift packaging/NativeSemanticCompletion.swift packaging/OFDReader.swift packaging/NativePDFReview.swift packaging/NativeOfficeLinks.swift packaging/NativeFilingSQLite.swift -lsqlite3 -o "$base/NativeQA"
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
        doc=ET.fromstring(z.read('word/document.xml'))
        if d.stem=='test-ticket':
            colored=[r for r in doc.iter(w+'r') if r.find(f'./{w}rPr/{w}color[@{w}val="FF0000"]') is not None]
            assert len(colored)==1 and ''.join(colored[0].itertext())=='核对现场'
            assert all(colored[0].find(w+'rPr/'+w+name) is not None for name in ('b','u'))
print('Native WebKit DOCX/PDF integration passed on nine templates')
PY
