#!/bin/bash
# Two editor versions, same WKWebView harness, same bundled fonts and same runner.
set -euo pipefail
[[ "$GITHUB_ACTIONS" = true && "$RUNNER_ENVIRONMENT" = github-hosted && "$(uname -sm)" = 'Darwin arm64' ]]
out="$RUNNER_TEMP/preview"
dir=$(mktemp -d "$RUNNER_TEMP/letter-perf.XXXXXX")
mkdir -p "$out" "$dir"/{base,new}
(cd "$1" && python3 build.py --macos)
for variant in base new; do
  src=.
  if [[ "$variant" = base ]]; then src=$1; fi
  cp "$src"/dist/macos/LetterAssistant.html "$dir/$variant/"
  cp fonts/{LetterFang,Song}.ttf "$dir/$variant/"
done
if grep -Fq 'window.letterDiagnostics=' "$dir/new/LetterAssistant.html"; then
  echo 'Unexpected diagnostics in release build'
  exit 1
fi
git -C "$1" rev-parse HEAD > "$out/base.sha"
git rev-parse HEAD > "$out/new.sha"
cat "$out/base.sha" "$out/new.sha"
"$RUNNER_TEMP/probe" "$dir/base/LetterAssistant.html" "$PWD/tests/mac-perf/profile.js" "$out/profile-base.json"
for round in 1 2 3; do
  order="base new"
  if [[ "$round" = 2 ]]; then order="new base"; fi
  for side in $order; do
    echo "Starting WKWebView $side $round"
    "$RUNNER_TEMP/probe" "$dir/$side/LetterAssistant.html" "$PWD/tests/mac-perf/probe.js" "$out/$side-$round.json"
    "$RUNNER_TEMP/probe" "$dir/$side/LetterAssistant.html" "$PWD/tests/mac-perf/appkit.js" "$out/appkit-$side-$round.json"
  done
done
python3 tests/mac-perf/report.py "$out" | tee -a "$GITHUB_STEP_SUMMARY"
