#!/bin/bash
# Run from the checkout root, exclusively on a disposable hosted Mac.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == macOS && $(uname -s) == Darwin ]] || exit 64
: "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}"
[[ "$RUNNER_TEMP" == /* && "$(cd "$RUNNER_TEMP" && pwd -P)" != / && "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]] || exit 65
dir=$(mktemp -d "$RUNNER_TEMP/word-dialog.XXXXXXXX")
out="$RUNNER_TEMP/mac-word26"
mkdir "$out" "$dir/app" "$dir/source"
printf '%s\n' "$GITHUB_SHA" > "$out/source.sha"
trap 'if [[ -f "$dir/proof.json" ]]; then cp "$dir/proof.json" "$out/proof.json"; cat "$out/proof.json"; echo; fi' EXIT
git archive "$GITHUB_SHA" | tar -xf - -C "$dir/source"
cd "$dir/source"
python3 build.py --macos
cp dist/macos/LetterAssistant.html fonts/{LetterFang,Song}.ttf "$dir/app/"
case "$#:${1:-}" in
  0:) set -- ;;
  1:--test-destination) set -- -D LETTER_WORD_TEST_DESTINATION ;;
  *) exit 64 ;;
esac
swiftc -parse-as-library -O -D LETTER_TEST_FIXTURES "$@" -framework Cocoa -framework WebKit \
  packaging/{Updates,NativeMedia,NativeFiles,LayoutProof}.swift tests/mac-perf/WordDialog.swift -o "$dir/probe"
"$dir/probe" "$dir"
if (( $# )); then set -- --test-destination; fi
python3 tests/mac-perf/word-dialog-check.py "$dir" "$@" | tee "$out/verified.json"
