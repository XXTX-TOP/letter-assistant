#!/bin/bash
# After the normal Linux build and install.sh prerequisites, in a separate, clean profile:
# bash tests/linux/word-ui-run.sh "$RUNNER_TEMP"/debs/*.deb
# Collect $RUNNER_TEMP/linux-evidence/word-ui even on failure. No installation.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && $(id -u) != 0 ]] || exit 2
[[ $# == 1 ]] || exit 2
[[ $(dpkg-deb -f "$1" Package) == letter-assistant-preview ]]
[[ $1 == "$RUNNER_TEMP"/debs/*.deb && -f $1 && ! -L $1 ]]
[[ $(dpkg-deb -f "$1" Architecture) == "$(dpkg --print-architecture)" ]]
(cd "$RUNNER_TEMP/debs" && sha256sum -c SHA256SUMS)
if [[ -n "${LETTER_NATIVE_SEED_SHA256+x}" ]]; then
    [[ $(sha256sum "$1" | cut -d' ' -f1) == "$LETTER_NATIVE_SEED_SHA256" ]]
fi
here=$(cd "$(dirname "$0")" && pwd)
out="$RUNNER_TEMP/linux-evidence/word-ui"
mkdir -p "$(dirname "$out")"
mkdir "$out"
stage=$(mktemp -d "$RUNNER_TEMP/word-ui.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
dpkg-deb -x "$1" "$stage/pkg"
runtime="$RUNNER_TEMP/runtime/electron"
cmp "$runtime" "$stage/pkg/opt/letter-assistant-preview/electron"
status=0
for sample in plain photos; do
    home="$stage/$sample"
    mkdir -p "$home"/{Downloads,.config,.cache,.local/share} "$out/$sample"
    mkdir -m 700 "$home/run"
    # Same network isolation and unprivileged sandbox as installed.cjs.
    sudo unshare --net -- setpriv --reuid="$(id -u)" --regid="$(id -g)" --init-groups -- \
        env -i PATH=/usr/bin:/bin LANG=C.UTF-8 HOME="$home" XDG_CONFIG_HOME="$home/.config" \
        XDG_CACHE_HOME="$home/.cache" XDG_DATA_HOME="$home/.local/share" XDG_RUNTIME_DIR="$home/run" TMPDIR="$home/run" \
        GITHUB_ACTIONS="$GITHUB_ACTIONS" RUNNER_ENVIRONMENT="$RUNNER_ENVIRONMENT" GITHUB_SHA="$GITHUB_SHA" \
        GITHUB_RUN_ID="$GITHUB_RUN_ID" GDK_BACKEND=x11 GTK_USE_PORTAL=0 NO_AT_BRIDGE=1 \
        timeout -k 5s 90s xvfb-run -a -s '-screen 0 1600x1000x24 -nolisten tcp' dbus-run-session -- \
        python3 -IB "$here/word-ui-run.py" "$runtime" "$out/$sample" || status=1
done
exit "$status"
