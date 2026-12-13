#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
python3 build.py --macos
tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/letter-package.XXXXXXXX")
app="$tmpdir/工作联系函助手.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp dist/macos/LetterAssistant.html fonts/Fang.ttf fonts/Song.ttf fonts/*-OFL.txt fonts/Font-notice.txt packaging/Letter.icns "$app/Contents/Resources/"
swiftc -parse-as-library -O -target arm64-apple-macos11.0 -module-cache-path "$tmpdir/cache" -framework Cocoa -framework WebKit packaging/main.swift -o "$app/Contents/MacOS/LetterAssistant"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>LetterAssistant</string>
<key>NSHumanReadableCopyright</key><string>作者：熊世洁　邮箱：xxtxtop@gmail.com</string>
<key>CFBundleName</key><string>工作联系函助手</string>
<key>CFBundleDisplayName</key><string>工作联系函助手</string>
<key>CFBundleIdentifier</key><string>com.xxtx.letter-assistant</string>
<key>CFBundleShortVersionString</key><string>1.5.0</string>
<key>CFBundleVersion</key><string>12</string>
<key>CFBundleIconFile</key><string>Letter.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>LSMinimumSystemVersion</key><string>11.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - --options runtime "$app"
codesign --verify --strict --deep "$app"
pkgbuild --component "$app" --install-location /Applications --identifier com.xxtx.letter-assistant --version 1.5.0 dist/LetterAssistant-1.5.0-macOS-arm64.pkg
echo "$app"
