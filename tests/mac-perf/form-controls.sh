#!/bin/bash
set -euo pipefail
bash tests/mac-ci-runtime.sh
umask 077
work=$(mktemp -d "${RUNNER_TEMP:?}/form-controls.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
swiftc -parse-as-library -target arm64-apple-macos26.0 \
  -module-cache-path "$work/cache" -framework Cocoa -framework WebKit \
  packaging/NativeFormControl.swift packaging/NativeFormBridge.swift \
  tests/mac-perf/NativeFormControlTest.swift -o "$work/FormChecks"
"$work/FormChecks"
swiftc -parse-as-library -target arm64-apple-macos26.0 \
  -module-cache-path "$work/cache" -framework Cocoa -framework WebKit \
  packaging/NativeFormControl.swift packaging/NativeFormBridge.swift \
  tests/mac-perf/NativeFormChoiceHistoryTest.swift -o "$work/ChoiceChecks"
"$work/ChoiceChecks"
