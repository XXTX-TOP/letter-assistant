#!/usr/bin/env bash
set -euo pipefail
if [[ ${GITHUB_ACTIONS:-} != true || ${RUNNER_ENVIRONMENT:-} != github-hosted || ${RUNNER_OS:-} != Linux ]]; then
  echo 'Only GitHub-hosted Linux runners may run this test.' >&2
  exit 2
fi
cd "$(dirname "$0")/.."
work=$(mktemp -d "$RUNNER_TEMP/letter-room.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
(cd collab && GOTOOLCHAIN=local GOPROXY=off go build -trimpath -o "$work/LetterPeer" .)
timeout 180s python3 -u tests/peer-room-live.py "$work"
timeout 115s python3 -Bu tests/peer-direct-nat.py "$work"
