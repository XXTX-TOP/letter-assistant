#!/bin/bash
# Run only within a prepared private scratch directory on an idle PR guest.
# code/ contains the reviewed sources, models/ the original verified files.
set -euo pipefail
umask 077
test "$#" = 1
case "$1" in
    --men-first|--men-third) ;;
    *) exit 64 ;;
esac
ulimit -c 0
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
[[ "$(pwd -P)" =~ ^/private/tmp/letter-Q3-local\.[a-zA-Z0-9]{8}$ ]]
test "$(stat -f '%u:%OLp' .)" = "$(id -u):700"
test "$(uname -m)" = arm64
test "$(sysctl -n hw.model)" = VirtualMac2,1
test "$(stat -f %u /dev/console)" = "$(id -u)"
test "$(sw_vers -productVersion | cut -d. -f1)" -ge 26
test -d /Library/LetterPR
for role in LetterPerf LetterVM LetterRunner LetterRelease; do test ! -e "/Library/$role"; done
if pgrep -x Runner.Worker >/dev/null; then exit 1; else test "$?" = 1; fi
test ! -e events.txt
test ! -e LetterQ3.app
test ! -e LetterAssistant.html
test -x env/python/bin/python3.12
test -d run
test -d models
test -f code/dist/macos/LetterAssistant.html
cp code/dist/macos/LetterAssistant.html LetterAssistant.html
target=LetterQ3.app/Contents
mkdir -p "$target/MacOS"
cat >"$target/Info.plist" <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>LetterQ3</string>
<key>CFBundleIdentifier</key><string>com.xxtx.letter.qa.synthetic.qwen</string>
<key>CFBundleExecutable</key><string>LetterQ3</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSMinimumSystemVersion</key><string>26.0</string>
<key>NSSupportsAutomaticTermination</key><false/>
</dict></plist>
XML
swiftc -parse-as-library -target arm64-apple-macos26.0 -module-cache-path "$PWD/run/cache" \
  -framework AppKit -framework WebKit code/packaging/NativeFormControl.swift \
  code/packaging/NativeFormBridge.swift code/tests/mac-perf/generation/SystemInput.swift \
  -o "$target/MacOS/LetterQ3" >compile.log 2>&1 || { head -30 compile.log; exit 2; }
if pgrep -x Runner.Worker >/dev/null; then exit 1; else test "$?" = 1; fi
test "$(stat -f '%u' /dev/console)" = "$(id -u)"
/usr/bin/open -n -W --stdout "$PWD/app-out.log" --stderr "$PWD/app-err.log" "$PWD/LetterQ3.app" --args "$1" --private-pr-qwen3
cat events.txt
if grep -q '^FAIL ' events.txt; then exit 1; fi
grep -Fxq 'prior input source restored=true' events.txt
grep -Fxq 'PASS Qwen3 committed input and stale response checks' events.txt
grep -Fxq 'PASS original text, saved draft and preview contain confirmed input only' events.txt
grep -Fxq 'PASS consecutive system Pinyin, three single-character and two two-character commits' events.txt
test -s consecutive.png
test -s generated.png
test -s marked.png
test -s latest.png
