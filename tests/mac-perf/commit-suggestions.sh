#!/bin/bash
set -euo pipefail
bash tests/mac-ci-runtime.sh
case "${GITHUB_EVENT_NAME:-}:${GITHUB_RUN_ATTEMPT:-}:${RUNNER_NAME:-}" in
  pull_request:1:letter-mac-arm64-isolated-pr-[12]) ;;
  *) echo "Requires the reviewed PR VM" >&2; exit 2 ;;
esac
umask 077
work=$(mktemp -d "${RUNNER_TEMP:?}/commit-suggestions.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
flags=(-parse-as-library -target arm64-apple-macos26.0 -module-cache-path "$work/cache" -framework Cocoa -framework WebKit)
cat packaging/NativeSemanticCompletion.swift tests/NativeSemanticCompletionTest.swift > "$work/SemanticChecks.swift"
swiftc "${flags[@]}" -D LETTER_SEMANTIC_RECEIPTS packaging/NativeAI.swift "$work/SemanticChecks.swift" -o "$work/SemanticChecks"
"$work/SemanticChecks" local_ai -localAI.semanticComposition NO
# A bare accessory process started by the runner may never become the key
# application. Launch an isolated foreground app, forwarding identity only.
app="$work/SuggestionWindow.app"
mkdir -p "$app/Contents/MacOS"
cat >"$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>SuggestionWindow</string>
<key>CFBundleIdentifier</key><string>com.xxtx.letter.qa.suggestion-window</string>
<key>CFBundleExecutable</key><string>SuggestionWindow</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSMinimumSystemVersion</key><string>26.0</string>
<key>NSSupportsAutomaticTermination</key><false/>
</dict></plist>
PLIST
swiftc "${flags[@]}" -D LETTER_TEST_FIXTURES -D LETTER_SUGGESTION_WINDOW_TEST \
    packaging/NativeFormControl.swift packaging/NativeFormBridge.swift \
    tests/mac-perf/NativeSuggestionWindowTest.swift -o "$app/Contents/MacOS/SuggestionWindow"
identity=()
for name in GITHUB_ACTIONS GITHUB_REPOSITORY_ID GITHUB_EVENT_NAME GITHUB_RUN_ATTEMPT \
            RUNNER_NAME RUNNER_OS RUNNER_ARCH RUNNER_ENVIRONMENT LETTER_MAC_ISOLATED; do
    identity+=(--env "$name=${!name}")
done
/usr/bin/open -n -W "${identity[@]}" --stdout "$work/out" --stderr "$work/err" \
    "$app" --args --isolated-suggestion-window
cat "$work/out" "$work/err"
# Launch Services reports launch, not the application's exit status.
for proof in accept repeatTab withdraw escape previewTab predictionTab mixedTab finished; do
    grep -Fxq "PASS native suggestion window $proof" "$work/out"
done
