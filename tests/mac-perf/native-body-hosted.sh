#!/bin/bash
set -euo pipefail
test "$GITHUB_ACTIONS:$RUNNER_ENVIRONMENT:$RUNNER_OS:$RUNNER_ARCH:$(uname -m)" = true:github-hosted:macOS:ARM64:arm64
echo "Apple Silicon TextKit 2 / $(sw_vers -productVersion) / $GITHUB_SHA"
node tests/mac-perf/native-body-bridge.cjs
dir=$(mktemp -d "$RUNNER_TEMP/body-input.XXXXXXXX")
swift=(xcrun swiftc -parse-as-library -O -target arm64-apple-macos14.0 -D PREVIEW_TEXTKIT -D LETTER_TEST_FIXTURES)
"${swift[@]}" packaging/NativeBodyDelta.swift tests/mac-perf/NativeDeltaChecks.swift -o "$dir/delta"
"$dir/delta"
"${swift[@]}" packaging/NativeBodyDelta.swift packaging/NativeBodyInput.swift \
  tests/mac-perf/NativeBodyInputChecks.swift -o "$dir/input"
"$dir/input"
