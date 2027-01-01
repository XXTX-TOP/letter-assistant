#!/bin/bash
set -euo pipefail
if [[ $# -gt 1 || "${1-arm64}" != arm64 ]]; then
  echo 'Usage: bash packaging/macos.sh [arm64]' >&2
  exit 2
fi
if [[ "$(/usr/bin/uname -s)" != Darwin || "$(/usr/bin/uname -m)" != arm64 ]]; then
  echo 'Mac builds require native Apple Silicon (arm64), without Rosetta.' >&2
  exit 2
fi
if [[ "$(/usr/bin/sw_vers -productVersion | cut -d. -f1)" -lt 26 ]]; then
  echo 'The Mac app requires macOS 26 or newer.' >&2
  exit 2
fi
readonly arch=arm64
if [[ "${LETTER_PERSONAL_PREVIEW:-0}" == 1 && "${LETTER_PREVIEW:-0}" != 1 ]];then
  echo 'Personal settings are confined to the preview app.' >&2
  exit 2
fi
cd "$(dirname "$0")/.."
python3 build.py --macos
python3 packaging/ofd/build.py
version=$(python3 -c 'import json; print(json.load(open(".codex-plugin/plugin.json"))["version"])')
tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/letter-package.XXXXXXXX")
# A preview runs in place. Give the helper a physical path even if TMPDIR
# uses /var or /tmp, both aliases on a standard macOS installation.
tmpdir=$(cd "$tmpdir" && pwd -P)
app="$tmpdir/工作联系函助手.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp dist/macos/LetterAssistant.html fonts/LetterFang.ttf fonts/Song.ttf fonts/*-OFL.txt fonts/Font-notice.txt packaging/Letter.icns packaging/update-ed25519.pub "$app/Contents/Resources/"
cp LICENSE "$app/Contents/Resources/LICENSE.txt"
# Tiny signed, fixed provider code/manifest only; no runtime or model weights.
cp local_ai/qwen.py local_ai/qwen_manifest.json local_ai/requirements-macos-arm64-py312.txt local_ai/qwen_runtime.json local_ai/model_manager.py local_ai/completion.py local_ai/continuation.py local_ai/completion_candidates.json local_ai/completion_grammar.json "$app/Contents/Resources/"
# Only the application builder compiles the numerical kernels. Keep native
# code signed inside Frameworks, never in a user-writable worker directory.
cp local_ai/letter_kernels.py "$app/Contents/Resources/"
python3 -IB local_ai/native/build.py "$app/Contents/Frameworks"
kernels="$app/Contents/Frameworks/libLetterKernels.dylib"
chmod 755 "$app/Contents/Frameworks"
chmod 644 "$kernels" "$app/Contents/Resources/letter_kernels.py"
test "$(lipo -archs "$kernels")" = "$arch"
codesign --force --sign - --options runtime "$kernels"
codesign --verify --strict "$kernels"
cp dist/macos/OFDReader.html packaging/ofd/THIRD-PARTY-NOTICES.txt "$app/Contents/Resources/"
python3 -B office/package.py --word-manifest "$app/Contents/Resources/LetterAssistant.xml"
python3 packaging/build_peer.py darwin "$arch" "$app/Contents/MacOS/LetterPeer" "$app/Contents/Resources/Go-LICENSE.txt"
chmod 755 "$app/Contents/MacOS/LetterPeer"
test "$(lipo -archs "$app/Contents/MacOS/LetterPeer")" = "$arch"
peerID=com.xxtx.letter-assistant.peer
if [[ "${LETTER_PREVIEW:-0}" == 1 ]]; then peerID=com.xxtx.letter-assistant.preview.peer;fi
codesign --force --sign - --identifier "$peerID" --options runtime "$app/Contents/MacOS/LetterPeer"
codesign --verify --strict "$app/Contents/MacOS/LetterPeer"
cp packaging/DocKindModel.json "$app/Contents/Resources/"
if [[ "${LETTER_PREVIEW:-0}" == 1 && "${LETTER_PERSONAL_PREVIEW:-0}" == 1 ]]; then
  python3 -IB packaging/personal_options.py > "$app/Contents/Resources/personal-options.js"
fi
chmod 644 "$app/Contents/Resources/"*
python3 -B packaging/doc_kind_model.py "$tmpdir/DocKindModel.mlmodel"
# Keep the private build root and its umask. Stage only model bytes before signing.
mkdir "$tmpdir/compiled"
xcrun coremlcompiler compile "$tmpdir/DocKindModel.mlmodel" "$tmpdir/compiled"
python3 -IBS packaging/mac_bundle_assets.py stage-model \
  "$tmpdir/compiled/DocKindModel.mlmodelc" "$app/Contents/Resources/DocKindModel.mlmodelc"
test -d "$app/Contents/Resources/DocKindModel.mlmodelc"
python3 -B packaging/swift_build.py "$arch" --module-cache "$tmpdir/cache" --output "$app/Contents/MacOS/LetterAssistant"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>LetterAssistant</string>
<key>NSHumanReadableCopyright</key><string>作者：熊世洁　邮箱：xxtxtop@gmail.com</string>
<key>CFBundleName</key><string>工作联系函助手</string>
<key>CFBundleDisplayName</key><string>工作联系函助手</string>
<key>CFBundleIdentifier</key><string>com.xxtx.letter-assistant</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>20</string>
<key>CFBundleSupportedPlatforms</key><array><string>MacOSX</string></array>
<key>NSAppleEventsUsageDescription</key><string>仅在您选择 Word 核页或逐页核对时，只读打开本机副本。不会让 Word 写入文件夹或另存文件。</string>
<key>NSSpeechRecognitionUsageDescription</key><string>仅在您选定本机录音并开始识别时，使用本地语音模型转写，不启动麦克风或上传录音。</string>
<key>NSLocalNetworkUsageDescription</key><string>仅在您选择查找或共享时发现同网的文书助手。双方核对设备后，可共同编辑所选文稿。</string>
<key>CFBundleIconFile</key><string>Letter.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>LSMinimumSystemVersion</key><string>26.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
chmod 755 "$app" "$app/Contents" "$app/Contents/MacOS" "$app/Contents/Resources" "$app/Contents/MacOS/LetterAssistant"
chmod 644 "$app/Contents/Info.plist"
test "$(lipo -archs "$app/Contents/MacOS/LetterAssistant")" = "$arch"
if [[ "${LETTER_PREVIEW:-0}" == 1 ]]; then
  # A separate development identity keeps installed drafts and updates isolated.
  plutil -replace CFBundleIdentifier -string com.xxtx.letter-assistant.preview "$app/Contents/Info.plist"
  plutil -replace CFBundleExecutable -string LetterPreview "$app/Contents/Info.plist"
  plutil -replace CFBundleDisplayName -string "工作联系函助手预览" "$app/Contents/Info.plist"
  if [[ "${LETTER_PERSONAL_PREVIEW:-0}" == 1 ]]; then
    plutil -replace CFBundleDisplayName -string "工作联系函助手 · 个人体验版" "$app/Contents/Info.plist"
    plutil -insert LetterPersonalPreview -bool true "$app/Contents/Info.plist"
    # Only the read-only version notifier may resolve this public key.
    cp "$app/Contents/Resources/update-ed25519.pub" "$app/Contents/Resources/release-notice-ed25519.pub"
  fi
  mv "$app/Contents/MacOS/LetterAssistant" "$app/Contents/MacOS/LetterPreview"
  mv "$app/Contents/Resources/update-ed25519.pub" "$tmpdir/unused.pub"
  test ! -e "$app/Contents/Resources/update-ed25519.pub"
  if [[ "${LETTER_PERSONAL_PREVIEW:-0}" == 1 ]]; then
    cmp packaging/update-ed25519.pub "$app/Contents/Resources/release-notice-ed25519.pub"
  fi
fi
python3 -B packaging/helpbook.py "$app"
plutil -lint "$app/Contents/Info.plist"
# Ship the generation provider in every Mac build. Only the personal
# preview can carry persistent opt-ins.
test -s "$app/Contents/Resources/continuation.py"
cmp local_ai/continuation.py "$app/Contents/Resources/continuation.py"
if [[ "${LETTER_PERSONAL_PREVIEW:-0}" != 1 ]]; then
  test ! -e "$app/Contents/Resources/personal-options.js"
  if plutil -extract LetterPersonalPreview raw "$app/Contents/Info.plist" >/dev/null 2>&1; then
    echo 'Unexpected personal defaults in Mac bundle.' >&2
    exit 2
  fi
fi
# An arm64-only executable also needs the macOS platform in the bundle.
# Check both the native binary and the metadata before signing.
test "$(plutil -extract CFBundleSupportedPlatforms.0 raw "$app/Contents/Info.plist")" = MacOSX
executable=$(plutil -extract CFBundleExecutable raw "$app/Contents/Info.plist")
metadata=$(xcrun vtool -show-build "$app/Contents/MacOS/$executable")
grep -Eq 'platform[[:space:]]+MACOS[[:space:]]*$' <<< "$metadata"
grep -Eq 'minos[[:space:]]+26[.]0([.]0)?[[:space:]]*$' <<< "$metadata"
test "$(plutil -extract LSMinimumSystemVersion raw "$app/Contents/Info.plist")" = 26.0
codesign --force --sign - --options runtime --entitlements packaging/word-events.plist "$app"
python3 -IBS packaging/mac_bundle_assets.py finish-signature "$app"
codesign --verify --strict --deep "$app"
if [[ "${LETTER_PREVIEW:-0}" == 1 ]]; then echo "$app";exit 0;fi
# Build the flat component for comparison only. Publish its guarded Setup wrapper.
component="dist/LetterAssistant-$version-macOS-$arch.pkg"
pkgbuild --component "$app" --install-location /Applications --identifier com.xxtx.letter-assistant --version "$version" "$component"
python3 packaging/mac-installer.py "$component"
echo "$app"
