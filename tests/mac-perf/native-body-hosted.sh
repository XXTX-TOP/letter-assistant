#!/bin/bash
set -euo pipefail
bash "$(dirname "$0")/../mac-ci-runtime.sh" || exit 64
arch=$(uname -m)
mode=${1:-window}
case "$GITHUB_ACTIONS:$RUNNER_ENVIRONMENT:$RUNNER_OS:$RUNNER_ARCH:$arch:$mode" in
  true:self-hosted:macOS:ARM64:arm64:window|true:self-hosted:macOS:ARM64:arm64:profile) ;;
  true:github-hosted:macOS:X64:x86_64:window|true:github-hosted:macOS:ARM64:arm64:window|true:github-hosted:macOS:ARM64:arm64:profile) ;;
  *) exit 64 ;;
esac
echo "$arch TextKit 2 / $(sw_vers -productVersion) / $GITHUB_SHA"
case "$mode" in
  window) node tests/mac-perf/native-body-bridge.cjs ;;
  profile) ;;
  *) exit 64 ;;
esac
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
out="$RUNNER_TEMP/native-body-proof"
mkdir "$out"
printf '%s\n' "$GITHUB_SHA" > "$out/source.sha"
dir=$(mktemp -d "$RUNNER_TEMP/body-input.XXXXXXXX")
swift=(xcrun swiftc -parse-as-library -O -target "$arch-apple-macos14.0" -D PREVIEW_TEXTKIT -D LETTER_TEST_FIXTURES)
if [[ "$mode" == window ]]; then
  "${swift[@]}" packaging/NativeBodyDelta.swift tests/mac-perf/NativeDeltaChecks.swift -o "$dir/delta"
  "$dir/delta"
  "${swift[@]}" packaging/NativeBodyDelta.swift packaging/NativeBodyInput.swift \
    tests/mac-perf/NativeBodyInputChecks.swift -o "$dir/input"
  "$dir/input"
fi
# Exercise the ordinary Mac page inside a disposable VM. No installed app is modified.
python3 -B build.py --macos
cp dist/macos/LetterAssistant.html fonts/{LetterFang,Song}.ttf "$dir/"
native=(packaging/NativeBody{Delta,Input,Bridge}.swift)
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
"$dir/probe" "$dir/LetterAssistant.html" "$PWD/tests/mac-perf/native-body-window.js" "$out/result.json"
test -s "$out/committed.png"
test -s "$out/finding.png"
test -s "$out/finding-narrow.png"
test -s "$out/review-center.png"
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
                '-target',arch+'-apple-macos11.0','-framework','Cocoa','-framework','WebKit',
                *sources,'-lsqlite3','-o',str(out)],check=True)
if subprocess.check_output(['lipo','-archs',str(out)],text=True).strip()!=arch:
    raise SystemExit('wrong native app architecture')
print('PASS ordinary app linked without test fixtures on', arch)
PY
