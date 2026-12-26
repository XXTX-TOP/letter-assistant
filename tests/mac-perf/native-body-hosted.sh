#!/bin/bash
set -euo pipefail
bash "$(dirname "$0")/../mac-ci-runtime.sh" || exit 64
test "$GITHUB_ACTIONS:$RUNNER_ENVIRONMENT:$RUNNER_OS:$RUNNER_ARCH:$(uname -m)" = true:self-hosted:macOS:ARM64:arm64
echo "Apple Silicon TextKit 2 / $(sw_vers -productVersion) / $GITHUB_SHA"
mode=${1:-window}
case "$mode" in
  window) node tests/mac-perf/native-body-bridge.cjs ;;
  profile) ;;
  *) exit 64 ;;
esac
dir=$(mktemp -d "$RUNNER_TEMP/body-input.XXXXXXXX")
swift=(xcrun swiftc -parse-as-library -O -target arm64-apple-macos14.0 -D PREVIEW_TEXTKIT -D LETTER_TEST_FIXTURES)
if [[ "$mode" == window ]]; then
  "${swift[@]}" packaging/NativeBodyDelta.swift tests/mac-perf/NativeDeltaChecks.swift -o "$dir/delta"
  "$dir/delta"
  "${swift[@]}" packaging/NativeBodyDelta.swift packaging/NativeBodyInput.swift \
    tests/mac-perf/NativeBodyInputChecks.swift -o "$dir/input"
  "$dir/input"
fi
# Visible only on the GitHub VM. Build a separate page; do not replace the
# regular macOS resource, feed the object cache, install or sign any app.
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
out="$RUNNER_TEMP/native-body-proof"
mkdir "$out"
printf '%s\n' "$GITHUB_SHA" > "$out/source.sha"
python3 -B build.py --macos --native-body-preview
cp dist/macos-body-preview/LetterAssistant.html fonts/{LetterFang,Song}.ttf "$dir/"
native=(packaging/NativeBody{Delta,Input,Bridge}.swift)
if [[ "$mode" == profile ]]; then
  swift+=(-D LETTER_BODY_PROFILE)
  cat tests/mac-perf/appkit.js tests/mac-perf/native-body-profile.js > "$dir/native-body-profile.js"
fi
"${swift[@]}" -D LETTER_BODY_PROOF -framework Cocoa -framework WebKit \
  "${native[@]}" packaging/Updates.swift packaging/NativeMedia.swift \
  tests/mac-perf/{PreviewProbe,NativeBodyProof}.swift -o "$dir/probe"
if [[ "$mode" == profile ]]; then
  "$dir/probe" "$dir/LetterAssistant.html" "$dir/native-body-profile.js" "$out/result.json"
  python3 -IB tests/mac-perf/native-body-report.py "$out/result.json" "$out/comparison.json"
  exit 0
fi
"$dir/probe" "$dir/LetterAssistant.html" "$PWD/tests/mac-perf/native-body-window.js" "$out/result.json"
test -s "$out/committed.png"
# Link the actual app separately, without adding test hooks or test-only flags.
python3 -B - "$dir" <<'PY'
from pathlib import Path
import runpy
import subprocess
import sys

sources = runpy.run_path('packaging/swift_build.py')['SOURCES']
added = [f'packaging/NativeBody{part}.swift' for part in ('Delta','Input','Bridge')]
assert not set(sources).intersection(added)
out = Path(sys.argv[1]) / 'main-preview'
subprocess.run(['xcrun','swiftc','-parse-as-library','-Onone','-D','PREVIEW_TEXTKIT',
                '-target','arm64-apple-macos14.0','-framework','Cocoa','-framework','WebKit',
                *sources,*added,'-lsqlite3','-o',str(out)],check=True)
if subprocess.check_output(['lipo','-archs',str(out)],text=True).strip()!='arm64':
    raise SystemExit('expected arm64 app')
print('PASS native preview main linked without test fixtures on ARM64')
PY
