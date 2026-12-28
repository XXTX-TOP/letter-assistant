#!/bin/bash
# Tiny synthetic measurements exercise the reporter, never the release benchmark.
set -euo pipefail
work=$(mktemp -d "${TMPDIR:-/tmp}/paragraph-report.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cat > "$work/main.swift" <<'SWIFT'
import Foundation
let mode = CommandLine.arguments[1]
let limit: UInt64 = mode == "equal" ? 10_000_000 : mode == "over" ? 10_000_001 : 9_999_999
let samples = [50_000_000, limit] + [UInt64](repeating: 1_000_000, count: 19)
try NativeParagraphReport.finish(samples, seen: mode == "count" ? 22 : 21, admitted: 15) {
    NativeParagraphReport.mark("PHASE checking")
    if mode == "late" { NativeParagraphReport.fail("fixed-parity", sample: 7) }
}
SWIFT
swiftc -O tests/NativeParagraphReport.swift "$work/main.swift" -o "$work/check"
for mode in ok equal over late count; do
  status=0
  "$work/check" "$mode" > "$work/log" 2>&1 || status=$?
  if [ "$mode" = ok ]; then
    test "$status" = 0
    test "$(wc -l < "$work/log" | tr -d ' ')" = 3
    sed -n '1p' "$work/log" | grep -qF 'P50_ms=1.0 P95_ms=9.999999'
    sed -n '2p' "$work/log" | grep -qx 'PHASE checking'
    sed -n '3p' "$work/log" | grep -q '^PASS native/worker '
    continue
  fi
  test "$status" = 1
  if grep -q 'PASS' "$work/log"; then exit 1; fi
  case "$mode" in
    equal|over)
      head -n 1 "$work/log" | grep -q '^METRICS native/worker .*P95_ms=10\.'
      if grep -q 'PHASE checking' "$work/log"; then exit 1; fi
      grep -qx 'FAIL native/worker stage=p95' "$work/log" ;;
    late)
      grep -qx 'PHASE checking' "$work/log"
      grep -qx 'FAIL native/worker stage=fixed-parity sample=7' "$work/log" ;;
    count)
      grep -qx 'FAIL native/worker stage=measurement-count' "$work/log" ;;
  esac
done
echo 'Verified timing, count and late-failure diagnostics on five synthetic cases'
