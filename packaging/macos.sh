#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
lan=${LETTER_LAN_PREVIEW:-0}
if [[ "$lan" == 1 && "${LETTER_PREVIEW:-0}" == 1 ]]; then echo "Choose only one preview channel" >&2; exit 2; fi
python3 build.py --macos
version=$(python3 -c 'import json; print(json.load(open(".codex-plugin/plugin.json"))["version"])')
case "${1:-both}" in
  both) targets=(arm64 x86_64) ;;
  x86_64|arm64) targets=("$1") ;;
  *) echo "Usage: bash packaging/macos.sh [arm64|x86_64|both]" >&2; exit 2 ;;
esac
for arch in "${targets[@]}"; do
tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/letter-package.XXXXXXXX")
# A preview runs in place. Give the helper a physical path even if TMPDIR
# uses /var or /tmp, both aliases on a standard macOS installation.
tmpdir=$(cd "$tmpdir" && pwd -P)
app="$tmpdir/工作联系函助手.app"
if [[ "$lan" == 1 ]]; then app="$tmpdir/stage/工作联系函助手协作版.app"; fi
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp dist/macos/LetterAssistant.html packaging/Letter.icns packaging/update-ed25519.pub "$app/Contents/Resources/"
cp LICENSE "$app/Contents/Resources/LICENSE.txt"
python3 -B office/package.py --word-manifest "$app/Contents/Resources/LetterAssistant.xml"
python3 packaging/build_peer.py darwin "$arch" "$app/Contents/MacOS/LetterPeer" "$app/Contents/Resources/Go-LICENSE.txt"
chmod 755 "$app/Contents/MacOS/LetterPeer"
test "$(lipo -archs "$app/Contents/MacOS/LetterPeer")" = "$arch"
peerID=com.xxtx.letter-assistant.peer
if [[ "${LETTER_PREVIEW:-0}" == 1 ]]; then peerID=com.xxtx.letter-assistant.preview.peer;fi
if [[ "$lan" == 1 ]]; then peerID=com.xxtx.letter-assistant.lan.peer;fi
codesign --force --sign - --identifier "$peerID" --options runtime "$app/Contents/MacOS/LetterPeer"
codesign --verify --strict "$app/Contents/MacOS/LetterPeer"
chmod 644 "$app/Contents/Resources/"*
swiftc -parse-as-library -O -target "$arch-apple-macos11.0" -module-cache-path "$tmpdir/cache" -framework Cocoa -framework WebKit packaging/main.swift packaging/MacWorkspace.swift packaging/MacInspector.swift packaging/NativeHelp.swift packaging/WordAddin.swift packaging/Updates.swift packaging/NativeMedia.swift packaging/NativeFiles.swift packaging/LayoutProof.swift packaging/NativePeer.swift packaging/VaultStore.swift packaging/NativeVault.swift -o "$app/Contents/MacOS/LetterAssistant"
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
<key>CFBundleVersion</key><string>19</string>
<key>CFBundleSupportedPlatforms</key><array><string>MacOSX</string></array>
<key>NSAppleEventsUsageDescription</key><string>仅在您选择 Word 核页或逐页核对时，只读打开本机副本。不会让 Word 写入文件夹或另存文件。</string>
<key>NSLocalNetworkUsageDescription</key><string>仅在您选择查找或共享时发现同网的文书助手。双方核对设备后，可共同编辑所选文稿。</string>
<key>CFBundleIconFile</key><string>Letter.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>LSMinimumSystemVersion</key><string>11.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
chmod 755 "$app" "$app/Contents" "$app/Contents/MacOS" "$app/Contents/Resources" "$app/Contents/MacOS/LetterAssistant"
chmod 644 "$app/Contents/Info.plist"
test "$(lipo -archs "$app/Contents/MacOS/LetterAssistant")" = "$arch"
if [[ "$lan" == 1 ]]; then
  plist="$app/Contents/Info.plist"
  plutil -replace CFBundleIdentifier -string com.xxtx.letter-assistant.lan "$plist"
  plutil -replace CFBundleExecutable -string LetterLAN "$plist"
  plutil -replace CFBundleName -string "工作联系函助手协作版" "$plist"
  plutil -replace CFBundleDisplayName -string "工作联系函助手协作版" "$plist"
  plutil -replace LSMinimumSystemVersion -string "12.0" "$plist"
  mv "$app/Contents/MacOS/LetterAssistant" "$app/Contents/MacOS/LetterLAN"
  mv "$app/Contents/Resources/update-ed25519.pub" "$tmpdir/unused.pub"
  mv "$app/Contents/Resources/LetterAssistant.xml" "$tmpdir/unused.xml"
elif [[ "${LETTER_PREVIEW:-0}" == 1 ]]; then
  # A separate development identity keeps installed drafts and updates isolated.
  plutil -replace CFBundleIdentifier -string com.xxtx.letter-assistant.preview "$app/Contents/Info.plist"
  plutil -replace CFBundleExecutable -string LetterPreview "$app/Contents/Info.plist"
  plutil -replace CFBundleDisplayName -string "工作联系函助手预览" "$app/Contents/Info.plist"
  mv "$app/Contents/MacOS/LetterAssistant" "$app/Contents/MacOS/LetterPreview"
  mv "$app/Contents/Resources/update-ed25519.pub" "$tmpdir/unused.pub"
fi
python3 -B packaging/helpbook.py "$app"
python3 -B packaging/mac-installer.py --check-app "$app"
plutil -lint "$app/Contents/Info.plist"
# An arm64-only executable also needs the macOS platform in the bundle.
# Check both the native binary and the metadata before signing.
test "$(plutil -extract CFBundleSupportedPlatforms.0 raw "$app/Contents/Info.plist")" = MacOSX
executable=$(plutil -extract CFBundleExecutable raw "$app/Contents/Info.plist")
xcrun vtool -show-build "$app/Contents/MacOS/$executable" | grep -Eq 'platform[[:space:]]+MACOS[[:space:]]*$'
codesign --force --sign - --options runtime --entitlements packaging/word-events.plist "$app"
codesign --verify --strict --deep "$app"
if [[ "$lan" == 1 ]]; then
  component="$PWD/dist/LetterAssistant-$version-lan.1-macOS-$arch.pkg"
  pkgbuild --analyze --root "$tmpdir/stage" "$tmpdir/components.plist"
  plutil -replace 0.BundleIsRelocatable -bool NO "$tmpdir/components.plist"
  pkgbuild --root "$tmpdir/stage" --component-plist "$tmpdir/components.plist" \
    --install-location /Applications --identifier com.xxtx.letter-assistant.lan --version "$version" "$component"
  pkgutil --expand-full "$component" "$tmpdir/expanded"
  diff -qr "$tmpdir/stage" "$tmpdir/expanded/Payload"
  codesign --verify --strict --deep "$tmpdir/expanded/Payload/工作联系函助手协作版.app"
  echo "$app"
  continue
fi
if [[ "${LETTER_PREVIEW:-0}" == 1 ]]; then echo "$app";exit 0;fi
# Keep the same flat Payload and package identity for in-place installations.
component="dist/LetterAssistant-$version-macOS-$arch.pkg"
pkgbuild --component "$app" --install-location /Applications --identifier com.xxtx.letter-assistant --version "$version" "$component"
python3 packaging/mac-installer.py "$component"
echo "$app"
done
if [[ "$lan" != 1 && ${#targets[@]} == 2 && -f "$HOME/.config/letter-assistant/update-ed25519.key" ]]; then
  python3 packaging/sign_updates.py
fi
