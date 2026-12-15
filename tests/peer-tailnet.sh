#!/usr/bin/env bash
set -euo pipefail
if [[ ${GITHUB_ACTIONS:-} != true || ${RUNNER_ENVIRONMENT:-} != github-hosted || ${RUNNER_OS:-} != Linux || ${EUID:-0} == 0 ]]; then
  echo 'This fixture requires a disposable GitHub-hosted Linux runner.' >&2
  exit 2
fi
cd "$(dirname "$0")/.."
project=$PWD
work=$(mktemp -d "$RUNNER_TEMP/letter-ts.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
# The application builds offline using the pinned modules in collab/vendor.
export GOTOOLCHAIN=local
(cd collab && GOPROXY=off go build -trimpath -o "$work/LetterPeer" .)
test -c /dev/net/tun
# Use the upstream test network and client from the very same verified
# module, never a production account, auth key, or third-party relay.
cd "$work"
go mod download -json tailscale.com@v1.96.3 > module.json
module=$(python3 - <<'PY'
import json
m=json.load(open("module.json"))
assert m["Sum"] == "h1:CD5ZHmIUkLJ6+/cE0v5fhxbpUabP8vml0wTFHExp9vk="
assert m["GoModSum"]=="h1:/3lnZBYb2UEwnN0MNu2SDXUtT06AGd5k0s+OWx3WmcY="
print(m["Dir"])
PY
)
cd "$module"
go build -mod=readonly -o "$work/" ./cmd/tailscaled ./cmd/tailscale
go test -mod=readonly -c -o "$work/fixture" "$project/tests/peer-tailnet-fixture_test.go"
cd "$project"
timeout 210s python3 -u tests/peer-tailnet.py "$work"
