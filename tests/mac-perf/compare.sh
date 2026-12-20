#!/bin/bash
# Two editor versions, same WKWebView harness, same bundled fonts and same runner.
set -euo pipefail
[[ "$GITHUB_ACTIONS" = true && "$RUNNER_ENVIRONMENT" = github-hosted && "$(uname -sm)" = 'Darwin arm64' ]]
out="$RUNNER_TEMP/mac-perf"
dir=$(mktemp -d "$RUNNER_TEMP/letter-perf.XXXXXX")
mkdir -p "$out" "$dir"/{base,new}
swiftc -parse-as-library -O -D LETTER_TEST_FIXTURES -framework Cocoa -framework WebKit \
  packaging/Updates.swift packaging/NativeMedia.swift tests/mac-perf/PreviewProbe.swift -o "$dir/probe"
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
sysctl -n machdep.cpu.brand_string | tee "$out/processor.txt"
sw_vers -productVersion | tee "$out/system.txt"
for round in 1 2 3; do
  order="base new"
  if [[ "$round" = 2 ]]; then order="new base"; fi
  for side in $order; do
    echo "Starting WKWebView $side $round"
    "$dir/probe" "$dir/$side/LetterAssistant.html" "$PWD/tests/mac-perf/probe.js" "$out/$side-$round.json"
  done
done
python3 tests/mac-perf/report.py "$out" | tee -a "$GITHUB_STEP_SUMMARY"
python3 build.py --macos --diagnostics
cp fonts/{LetterFang,Song}.ttf dist/diagnostic-macos/
grep -Fq 'window.letterDiagnostics=' dist/diagnostic-macos/LetterAssistant.html
"$dir/probe" "$PWD/dist/diagnostic-macos/LetterAssistant.html" "$PWD/tests/mac-perf/probe.js" "$out/diagnostic.json"
# Collect only an availability/sampling summary on the hosted Mac. Never upload
# trace files, command arguments, paths, machine names or process dumps.
# Instruments may stall while attaching to a virtual runner. Its own time
# limit starts after attachment. Keep an independent wall-time bound too.
trace(){
  python3 - "$@" <<'PYTRACE'
import os
import signal
import subprocess
import sys

p = subprocess.Popen(['xcrun', 'xctrace', *sys.argv[1:]], start_new_session=True)
try:
    sys.exit(p.wait(timeout=75))
except subprocess.TimeoutExpired:
    os.killpg(p.pid, signal.SIGKILL)
    p.wait()
    sys.exit(124)
PYTRACE
}
if trace record --no-prompt --template 'Time Profiler' --time-limit 18s \
     --output "$dir/time.trace" --env GITHUB_ACTIONS=true --env RUNNER_ENVIRONMENT=github-hosted \
     --launch -- "$dir/probe" "$dir/new/LetterAssistant.html" "$PWD/tests/mac-perf/probe.js" "$dir/trace.json" \
     >"$dir/trace.log" 2>&1 &&
     trace export --input "$dir/time.trace" --toc --output "$dir/index.xml" &&
     test -s "$dir/trace.json" && grep -q 'time-profile' "$dir/index.xml"; then
  echo 'Time Profiler 仅采集探针宿主，未对 WebContent 归因。' | tee -a "$GITHUB_STEP_SUMMARY"
else
  echo 'Time Profiler 未取得完整记录，需在有权限的独立 Mac 复核。' | tee -a "$GITHUB_STEP_SUMMARY"
fi
