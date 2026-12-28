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
swiftc "${flags[@]}" -D LETTER_TEST_FIXTURES -D LETTER_SUGGESTION_WINDOW_TEST \
    packaging/NativeFormControl.swift packaging/NativeFormBridge.swift \
    tests/mac-perf/NativeSuggestionWindowTest.swift -o "$work/SuggestionWindow"
"$work/SuggestionWindow" --isolated-suggestion-window
