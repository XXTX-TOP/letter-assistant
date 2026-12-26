#!/bin/bash
# Display only the synthetic editor on an isolated GitHub-hosted macOS desktop.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == macOS && $(uname -s) == Darwin ]] || exit 64
: "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}"
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]] || exit 65
dir=$(mktemp -d "$RUNNER_TEMP/letter-gui.XXXXXX")
out="$RUNNER_TEMP/mac-gui26"
mkdir "$out"
printf '%s\n' "$GITHUB_SHA" > "$out/source.sha"
python3 build.py --macos
cp dist/macos/LetterAssistant.html fonts/{LetterFang,Song}.ttf "$dir/"
swiftc -parse-as-library -O -D LETTER_TEST_FIXTURES -D LETTER_WINDOW_PROOF \
  -framework Cocoa -framework WebKit packaging/Updates.swift packaging/NativeMedia.swift \
  tests/mac-perf/{PreviewProbe,WindowProof}.swift -o "$dir/probe"
"$dir/probe" "$dir/LetterAssistant.html" "$PWD/tests/mac-perf/window-gui.js" "$out/result.json"
