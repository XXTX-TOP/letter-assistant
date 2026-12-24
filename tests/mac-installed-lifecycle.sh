#!/bin/bash
# Actual installed-app launch and orderly quit; disposable CI only.
# StartupToEditable is the existing production signpost emitted only after
# WebKit has an enabled editor, settled draft restoration and save/export hooks.
set -euo pipefail
test "$(uname -s)" = Darwin
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_ACTIONS:-}" = true
app=/Applications/工作联系函助手.app
test -d "$app"
test -n "${RUNNER_TEMP:-}"
logs="$RUNNER_TEMP/swift-installed.log"
diagnostics="$RUNNER_TEMP/swift-installed-diagnostics.log"
subsystem=com.xxtx.letter-assistant
category=Performance
predicate='process == "LetterAssistant" AND subsystem == "com.xxtx.letter-assistant" AND category == "Performance"'
logger=
pid=
configured=false

# All events in this category carry only static performance stage names
# and the completion integer, never content, paths or document identifiers.
cleanup() {
  if [[ -n "$logger" ]]; then
    kill "$logger" 2>/dev/null || true
    wait "$logger" 2>/dev/null || true
  fi
  if [[ "$configured" = true ]]; then
    sudo /usr/bin/log config --reset --subsystem "$subsystem" --category "$category" || true
  fi
}
trap cleanup EXIT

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
# Enable the existing app-scoped signpost explicitly; do not enable global
# logging or change any release or app setting. Reset this mode on exit.
sudo /usr/bin/log config --subsystem "$subsystem" --category "$category" --mode 'signpost-enabled:on,signpost-persisted:on'
configured=true
started=$(date '+%Y-%m-%d %H:%M:%S')
/usr/bin/log stream --style ndjson --level info --signpost --predicate "$predicate" >"$logs" 2>"$diagnostics" &
logger=$!
sleep 1
kill -0 "$logger" || fail "Could not subscribe to native startup signposts"
open -n "$app"

for ((i=0;i<20;i++)); do
  pid=$(pgrep -x LetterAssistant || true)
  if [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 1
done
[[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null || fail "Installed native app did not launch"
echo "Installed native app PID $pid"

# An event must name the exact existing interval and its success integer.
# The stream is NDJSON, one event per line. Persistent log is the equivalent
# fallback if the stream buffers the line or the log daemon rotates it.
ready() { grep -F 'StartupToEditable' "$1" | grep -F 'completed=1' >/dev/null; }
for ((i=0;i<45;i++)); do
  kill -0 "$pid" 2>/dev/null || fail "Installed app exited before becoming editable"
  if ready "$logs"; then break; fi
  sleep 1
done
if ! ready "$logs"; then
  snapshot="$RUNNER_TEMP/swift-installed-persisted.log"
  /usr/bin/log show --style ndjson --signpost --start "$started" --predicate "$predicate" >"$snapshot" 2>>"$diagnostics" || fail "Could not inspect native startup signpost"
  ready "$snapshot" || fail "Installed app did not confirm StartupToEditable"
fi
echo "Installed native app reported StartupToEditable completed=1"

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
