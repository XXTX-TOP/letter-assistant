#!/bin/bash
# Actual installed-app launch and orderly quit; disposable CI only.
# The explicit stdout status is emitted by the existing StartupToEditable
# check after editable controls, draft restoration and save/export hooks.
set -euo pipefail
test "$(uname -s)" = Darwin
bash "$(dirname "$0")/mac-ci-runtime.sh"
test "${GITHUB_ACTIONS:-}" = true
app=/Applications/工作联系函助手.app
test -d "$app"
test -n "${RUNNER_TEMP:-}"
logs="$RUNNER_TEMP/swift-installed.log"
diagnostics="$RUNNER_TEMP/swift-installed-diagnostics.log"
pid=
umask 077
: >"$logs"
: >"$diagnostics"

fail() {
  echo "::error::$1"
  printf '%s\n' "$1" >> "$diagnostics"
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    # Only the fresh app on the disposable hosted runner. A failure remains
    # a failure: never force close it or suppress a modal save warning.
    /usr/bin/sample "$pid" 3 -file "$RUNNER_TEMP/swift-installed-sample.log" >/dev/null 2>&1 || true
  fi
  exit 1
}

if pgrep -x LetterAssistant >/dev/null; then fail "Unexpected existing app instance on disposable runner"; fi
# This job installs the candidate it just built, never a historical package.
resources="$app/Contents/Resources"
source_root=$(cd "$(dirname "$0")/.." && pwd)
test "$(/usr/bin/plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" = com.xxtx.letter-assistant
test "$(/usr/bin/plutil -extract CFBundleExecutable raw "$app/Contents/Info.plist")" = LetterAssistant
if /usr/bin/plutil -extract LetterPersonalPreview raw "$app/Contents/Info.plist" >/dev/null 2>&1; then
  fail "Unexpected personal defaults in installed production app"
fi
test ! -e "$resources/personal-options.js"
for worker in continuation.py completion.py qwen.py; do
  test -s "$resources/$worker" && test ! -L "$resources/$worker" &&
    cmp -s "$source_root/local_ai/$worker" "$resources/$worker" || fail "Installed Qwen provider mismatch"
done
echo "PASS installed Qwen3 generation and shortlist resources, no personal defaults"
# Use the actual installed bundle via LaunchServices. The opt-in only
# activates the unchanged native readiness query and a static marker;
# no document, filename, address or content is logged.
# open's stdout/env options are available on both targeted hosted macOS versions.
open -n --stdout "$logs" --stderr /dev/null \
  --env LETTER_HOSTED_STARTUP_PROBE=1 \
  --env "RUNNER_ENVIRONMENT=$RUNNER_ENVIRONMENT" --env "RUNNER_ARCH=$RUNNER_ARCH" \
  --env "LETTER_MAC_ISOLATED=${LETTER_MAC_ISOLATED:-}" --env "GITHUB_REPOSITORY_ID=$GITHUB_REPOSITORY_ID" \
  --env "GITHUB_ACTIONS=$GITHUB_ACTIONS" "$app"

for ((i=0;i<20;i++)); do
  pid=$(pgrep -x LetterAssistant || true)
  if [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 1
done
[[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null || fail "Installed native app did not launch"
echo "Installed native app PID $pid"

# Exact complete lines from the current fresh process only; no clock-based
# success fallback. The app itself checks the real WebKit editor readiness.
ready() { grep -Fx 'LETTER_HOSTED_EDITOR_READY' "$logs" >/dev/null; }
for ((i=0;i<45;i++)); do
  kill -0 "$pid" 2>/dev/null || fail "Installed app exited before becoming editable"
  if grep -Fx 'LETTER_HOSTED_EDITOR_NOT_READY' "$logs" >/dev/null; then
    fail "Installed app readiness check rejected"
  fi
  if ready; then break; fi
  sleep 1
done
ready || fail "Installed app did not confirm StartupToEditable"
echo "Installed native app reported StartupToEditable confirmed"

# The same normal quit as the old proof, but only once the actual editor is
# ready. A real save/quit failure still fails CI. Require process termination.
if ! /usr/bin/osascript -e 'with timeout of 45 seconds' -e 'tell application id "com.xxtx.letter-assistant" to quit' -e 'end timeout'; then
  fail "Installed app AppleEvent quit failed after readiness confirmation"
fi
for ((i=0;i<15;i++)); do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 1
done
if kill -0 "$pid" 2>/dev/null; then fail "Installed app did not exit normally"; fi
if pgrep -x LetterAssistant >/dev/null; then fail "Unexpected app instance after normal quit"; fi
echo "PASS: installed native app became editable and quit normally"
