#!/bin/bash
# Two editor versions, same WKWebView harness, same bundled fonts and same runner.
set -euo pipefail
[[ "$GITHUB_ACTIONS" = true && "$RUNNER_ENVIRONMENT" = github-hosted ]]
case "${EXPECTED_PROBE_ARCH:-arm64}" in
  arm64) [[ "$(uname -sm)" = 'Darwin arm64' ]] ;;
  x86_64) [[ "${PREVIEW_COMPARISON:-}" = compare16 && "$(uname -sm)" = 'Darwin x86_64' ]] ;;
  *) exit 2 ;;
esac
case "${PREVIEW_COMPARISON:-compare}" in
  compare) reference=18f90db3e30306ce063c87ff4f42ce20dd692e13 ;;
  compare16) reference=27e1c843d6395c465feeedfa597ae288152ba3bf ;;
  compare15) reference=432b7d08d41613c1581234a7003ffc9598dea0a5 ;;
  *) echo "Unknown Mac comparison" >&2; exit 2 ;;
esac
[[ "$(git -C "$1" rev-parse HEAD)" = "$reference" && "$(git rev-parse HEAD)" = "$GITHUB_SHA" ]]
out="$RUNNER_TEMP/preview"
dir=$(mktemp -d "$RUNNER_TEMP/letter-perf.XXXXXX")
mkdir -p "$out" "$dir"/{base,new}
uname -m > "$out/arch.txt"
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
    candidate=false
    if [[ "$side" = new ]]; then candidate=true; fi
    {
      printf 'const fieldTrial={candidate:%s,round:%d};\n' "$candidate" "$round"
      cat tests/mac-perf/field-timing.js
    } > "$dir/fields.js"
    "$RUNNER_TEMP/probe" "$dir/$side/LetterAssistant.html" "$dir/fields.js" "$out/fields-$side-$round.json"
  done
done
python3 tests/mac-perf/report.py "$out" | tee -a "$GITHUB_STEP_SUMMARY"
