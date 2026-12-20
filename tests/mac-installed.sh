#!/bin/bash
# Run only on the disposable GitHub macOS image, with the installed release bundle.
set -euo pipefail
if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_ENVIRONMENT:-}" != github-hosted || "${RUNNER_OS:-}" != macOS ]]; then
  echo 'Requires an isolated GitHub hosted Mac' >&2
  exit 2
fi
app=/Applications/工作联系函助手.app
if pgrep -x LetterAssistant >/dev/null; then echo 'Unexpected prior editor process'; exit 1; fi
trace=""
if [[ "$GITHUB_EVENT_NAME" == workflow_dispatch && "$GITHUB_REF" == refs/heads/codex/* && -z "${TEST_RELEASE_TAG:-}" ]]; then
  trace=$(mktemp "$RUNNER_TEMP/close.XXXXXXXX")
  # Only fixed phase names make it into the job log.
  trap 'grep -E "^LA_PHASE [a-z-]+$" "$trace" || true' EXIT
  open -n --stderr "$trace" --env LETTER_LIFECYCLE_TRACE=1 "$app"
else
  open -n "$app"
fi
sleep 4
pid=$(pgrep -x LetterAssistant)
[[ "$pid" =~ ^[0-9]+$ ]]
if pgrep -x LetterPeer; then echo 'Unexpected peer before opt-in'; exit 1; fi
osascript -e 'tell application id "com.xxtx.letter-assistant" to quit'
for _ in {1..50}; do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep .1
done
if kill -0 "$pid" 2>/dev/null; then echo 'The installed editor did not terminate'; exit 1; fi
if [[ -n "$trace" ]]; then
  grep -qx 'LA_PHASE writes-clear' "$trace"
  grep -qx 'LA_PHASE approved' "$trace"
  grep -qx 'LA_PHASE will-terminate' "$trace"
  if grep -Eq '^LA_PHASE (write-timeout|write-hook-error|writes-blocked|cancelled)$' "$trace"; then exit 1; fi
fi
echo 'PASS installed application launched, no peer before opt-in, confirmed quit'
