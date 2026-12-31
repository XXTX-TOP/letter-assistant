#!/bin/bash
set -euo pipefail
bash "$(dirname "$0")/../mac-ci-runtime.sh" || exit 64
arch=$(uname -m)
mode=${1:-window}
case "$GITHUB_ACTIONS:$RUNNER_ENVIRONMENT:$RUNNER_OS:$RUNNER_ARCH:$arch:$mode" in
  true:self-hosted:macOS:ARM64:arm64:window|true:self-hosted:macOS:ARM64:arm64:profile) ;;
  *) exit 64 ;;
esac
echo "$arch TextKit 2 / $(sw_vers -productVersion) / $GITHUB_SHA"
case "$mode" in
  window)
    node tests/mac-perf/native-body-bridge.cjs
    node tests/mac-perf/native-body-completion.cjs
    node --test tests/mac-perf/split-pdf-session.cjs
    ;;
  profile) ;;
  *) exit 64 ;;
esac
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
out="$RUNNER_TEMP/native-body-proof"
mkdir "$out"
printf '%s\n' "$GITHUB_SHA" > "$out/source.sha"
dir=$(mktemp -d "$RUNNER_TEMP/body-input.XXXXXXXX")
swift=(xcrun swiftc -parse-as-library -O -target "$arch-apple-macos26.0" -D PREVIEW_TEXTKIT -D LETTER_TEST_FIXTURES)
if [[ "$mode" == window ]]; then
  "${swift[@]}" packaging/NativeBodyDelta.swift tests/mac-perf/NativeDeltaChecks.swift -o "$dir/delta"
  "$dir/delta"
  "${swift[@]}" packaging/NativeBodyDelta.swift packaging/NativeBodyInput.swift packaging/NativeFormControl.swift \
    tests/mac-perf/NativeBodyInputChecks.swift -o "$dir/input"
  "$dir/input"
fi
# Exercise the ordinary Mac page inside a disposable VM. No installed app is modified.
python3 -B build.py --macos
cp dist/macos/LetterAssistant.html fonts/{LetterFang,Song}.ttf "$dir/"
native=(packaging/NativeBody{Delta,Input,Bridge}.swift packaging/NativeForm{Control,Bridge}.swift)
if [[ "$mode" == profile ]]; then
  swift+=(-D LETTER_BODY_PROFILE)
  cat tests/mac-perf/appkit.js tests/mac-perf/native-body-profile.js > "$dir/native-body-profile.js"
fi
"${swift[@]}" -D LETTER_BODY_PROOF -framework Cocoa -framework WebKit \
  "${native[@]}" packaging/Updates.swift packaging/NativeMedia.swift \
  packaging/Mac{Workspace,Inspector}.swift \
  tests/mac-perf/{PreviewProbe,NativeBodyProof,NativeReviewProof}.swift -o "$dir/probe"
if [[ "$mode" == profile ]]; then
  "$dir/probe" "$dir/LetterAssistant.html" "$dir/native-body-profile.js" "$out/result.json"
  python3 -IB tests/mac-perf/native-body-report.py "$out/result.json" "$out/comparison.json"
  exit 0
fi
# The Edit menu and its keyboard equivalents require a foreground app on the
# guest's unlocked desktop. Only the window test uses Launch Services.
app="$dir/BodyWindow.app"
mkdir -p "$app/Contents/MacOS"
mv "$dir/probe" "$app/Contents/MacOS/BodyWindow"
cat >"$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>BodyWindow</string>
<key>CFBundleIdentifier</key><string>com.xxtx.letter.qa.body-window</string>
<key>CFBundleExecutable</key><string>BodyWindow</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSMinimumSystemVersion</key><string>26.0</string>
<key>NSSupportsAutomaticTermination</key><false/>
</dict></plist>
PLIST
identity=()
for name in GITHUB_ACTIONS GITHUB_REPOSITORY_ID RUNNER_ARCH RUNNER_ENVIRONMENT \
            RUNNER_OS LETTER_MAC_ISOLATED; do
    identity+=(--env "$name=${!name}")
done
/usr/bin/open -n -W "${identity[@]}" --stdout "$dir/out" --stderr "$dir/err" \
    "$app" --args "$dir/LetterAssistant.html" "$PWD/tests/mac-perf/native-body-window.js" "$out/result.json"
cat "$dir/out" "$dir/err"
python3 -IB - "$out/result.json" <<'PY'
import json, sys
with open(sys.argv[1]) as source:
    result = json.load(source)
if not (all(result.get(k) is True for k in ('passed','hosted','visibleWebView'))
        and result.get('runnerEnvironment') == 'self-hosted'):
    raise SystemExit('Missing successful visible guest window evidence')
PY
test -s "$out/committed.png"
test -s "$out/finding.png"
test -s "$out/finding-narrow.png"
test -s "$out/review-center.png"
test -s "$out/suggestion-sheet.png"
test -s "$out/suggestion-split.png"
test -s "$out/choices-sheet.png"
test -s "$out/choices-split.png"
# Link the actual app separately, without adding test hooks or test-only flags.
python3 -B - "$dir" <<'PY'
from pathlib import Path
import platform
import runpy
import subprocess
import sys

sources = runpy.run_path('packaging/swift_build.py')['SOURCES']
added = [f'packaging/NativeBody{part}.swift' for part in ('Delta','Input','Bridge')]
assert all(sources.count(name) == 1 for name in added)
arch = platform.machine()
out = Path(sys.argv[1]) / 'main-preview'
subprocess.run(['xcrun','swiftc','-parse-as-library','-Onone',
                '-target',arch+'-apple-macos26.0','-framework','Cocoa','-framework','WebKit',
                *sources,'-lsqlite3','-o',str(out)],check=True)
if subprocess.check_output(['lipo','-archs',str(out)],text=True).strip()!=arch:
    raise SystemExit('wrong native app architecture')
print('PASS ordinary app linked without test fixtures on', arch)
PY
