#!/bin/bash
# GitHub-hosted, synthetic, non-publishing test of the public or same-run installer.
set -euo pipefail
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$GITHUB_ACTIONS" = true
test "$GITHUB_REPOSITORY" = XXTX-TOP/letter-assistant
test "$GITHUB_SHA" = "$(git rev-parse HEAD)"
test "$(id -u)" -ne 0
suite=$1 arch=$2
case "$arch:$(uname -m):$(dpkg --print-architecture)" in
  amd64:x86_64:amd64|arm64:aarch64:arm64) ;;
  *) echo 'Native runner required' >&2; exit 2 ;;
esac
here=tests/linux/rootfs
lock=$here/sources.json
readlock(){ jq -er --arg suite "$suite" --arg arch "$arch" "$1" "$lock"; }
case "$TEST_INPUT" in
  published-16)
    tag=$(readlock '.published16.tag')
    version=$(readlock '.published16.version')
    source_commit=$(readlock '.published16.commit')
    sums=$(readlock '.published16.sums') ;;
  published)
    sums=$(readlock '.sums')
    tag=$(readlock '.tag')
    version=$(readlock '.version')
    source_commit=$(readlock '.commit') ;;
  candidate)
    tag=''
    source_commit=$GITHUB_SHA
    version="$(jq -er '.version' .codex-plugin/plugin.json)+preview.$(git show -s --format=%ct HEAD).${GITHUB_SHA:0:9}" ;;
  *) exit 2 ;;
esac
base=$(readlock ".images[\$suite].base")
digest=$(readlock ".images[\$suite][\$arch]")
[[ $digest =~ ^[0-9a-f]{64}$ ]]
image="$base@sha256:$digest"
work=$(mktemp -d "$RUNNER_TEMP/rootfs-XXXXXX")
report=$RUNNER_TEMP/rootfs-report
mkdir "$report"
phase(){
  echo "$1" >"$report/stage"
  echo "::notice::[$suite/$arch] $1"
}
cleanup(){
  local rc=$?
  trap - EXIT
  if [[ -n ${offline:-} ]]; then docker rm -f "$offline" >/dev/null 2>&1 || :; fi
  if [[ -n ${container:-} ]]; then docker rm -f "$container" >/dev/null 2>&1 || :; fi
  if [[ -n ${prepared:-} ]]; then docker image rm "$prepared" >/dev/null 2>&1 || :; fi
  if (( rc != 0 )); then echo "::error::$suite/$arch failed at $(cat "$report/stage")"; fi
  # shellcheck disable=SC2016 # Markdown code spans.
  printf '### %s / %s\n\nTest commit `%s` · %s · exit %d · last stage %s\n\nImage `%s`\n\nHost kernel %s. Community rootfs only. No UOS/Kylin certification.\n' \
    "$suite" "$arch" "$GITHUB_SHA" "${tag:-candidate}" "$rc" "$(cat "$report/stage")" "$image" "$(uname -r)" >>"$GITHUB_STEP_SUMMARY"
  exit "$rc"
}
trap cleanup EXIT
phase download
name=letter-assistant-preview
file="${name}_${version}_${arch}.deb"
fetch(){ curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --max-time 240 -o "$2" "$1"; }
if [[ $TEST_INPUT == published || $TEST_INPUT == published-16 ]]; then
  url="https://github.com/$GITHUB_REPOSITORY/releases/download/$tag"
  fetch "$url/SHA256SUMS.txt" "$work/SHA256SUMS.txt"
  echo "$sums  $work/SHA256SUMS.txt" | sha256sum -c -
  fetch "$url/${file/+/%2B}" "$work/$file"
else
  cp "$RUNNER_TEMP/candidate/$file" "$work/$file"
  cp "$RUNNER_TEMP/candidate/SHA256SUMS" "$work/SHA256SUMS.txt"
  dpkg-deb -f "$work/$file" Depends | tr ',' '\n' | grep -Ex '[ ]*libx11-xcb1[ ]*'
fi
expected=$(awk -v file="$file" '$2==file {print $1}' "$work/SHA256SUMS.txt")
[[ $expected =~ ^[0-9a-f]{64}$ ]]
echo "$expected  $work/$file" | sha256sum -c -
test "$(dpkg-deb -f "$work/$file" Version)" = "$version"
test "$(dpkg-deb -f "$work/$file" Architecture)" = "$arch"
jq -n --arg source "$source_commit" --arg test "$GITHUB_SHA" --arg suite "$suite" \
 --arg arch "$arch" --arg image "$image" --arg file "$file" --arg sha "$expected" \
 '{source:$source,test:$test,suite:$suite,arch:$arch,image:$image,file:$file,sha256:$sha,target_hardware:false}' >"$report/origin.json"
# Read only the named recipes, never a fork's login, build or push commands.
phase recipe
readlock ".recipes[\$suite] // {}" >"$report/recipes.json"
while IFS=$'\t' read -r path sha; do
  fetch "https://raw.githubusercontent.com/XXTX-TOP/$path" "$work/recipe"
  echo "$sha  $work/recipe" | sha256sum -c -
  case "$path" in
    Dockerfiles/*) grep -Fxq "FROM linuxdeepin/$suite" "$work/recipe" ;;
    */yangtze.multistrap)
      grep -Fxq "arch=$arch" "$work/recipe"
      grep -Fxq "suite=$suite" "$work/recipe" ;;
    openkylin-docker/*/Dockerfile) grep -Fxq "ADD $suite-rootfs.tar.gz /" "$work/recipe" ;;
    *) exit 1 ;;
  esac
  echo "Verified $path"
done < <(jq -r 'to_entries[]|[.key,.value]|@tsv' "$report/recipes.json")
phase image
docker pull --platform "linux/$arch" "$image"
test "$(docker image inspect --format '{{.Architecture}}' "$image")" = "$arch"
phase provision
# No host volume, socket, environment, credentials or old Dockerfile login step.
# The legacy desktop image ships unfinished udisks2 setup. Never let it
# enumerate or trigger the runner's actual devices while configuring packages.
isolation=()
if [[ $suite == yangtze ]]; then
  isolation+=(--tmpfs '/sys:size=1m,nosuid,nodev,noexec')
fi
container=$(docker create "${isolation[@]}" --user 0:0 --workdir / --entrypoint /bin/bash "$image" /prepare.sh "$suite" "$arch")
docker cp "$work/$file" "$container:/test.deb"
docker cp "$here/prepare.sh" "$container:/prepare.sh"
docker cp /etc/ssl/certs/ca-certificates.crt "$container:/tmp/roots.crt"
docker start -a "$container" >"$work/apt.log" 2>&1 || { head -9 "$work/apt.log"; grep -E "Failed to write|^E: |^Err:|processing package" "$work/apt.log" | head -10 || true; tail -26 "$work/apt.log"; exit 1; }
test "$(docker inspect -f '{{.State.ExitCode}}' "$container")" = 0
head -8 "$work/apt.log"
tail -6 "$work/apt.log"
prepared=$(docker commit "$container")
phase install
mkdir "$work/profile" "$work/harness"
# Only the disposable profile is writable by the guest.
offline=$(docker run -d --network none --user 0:0 --workdir / --entrypoint /bin/sleep \
  --mount "type=bind,src=$work/profile,dst=/proof" "$prepared" infinity)
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$offline")" = none
inside(){ docker exec "$offline" "$@"; }
# Supply a synthetic unprivileged identity for D-Bus, without mounting the
# runner's account database or copying its user profile.
# shellcheck disable=SC2016 # Expanded by the container shell.
inside /bin/sh -eu -c '
  if ! getent group "$2" >/dev/null; then
    printf "probe:x:%s:\n" "$2" >> /etc/group
  fi
  if ! getent passwd "$1" >/dev/null; then
    printf "probe:x:%s:%s:Test:/proof/home:/bin/false\n" "$1" "$2" >> /etc/passwd
  fi
' probe "$(id -u)" "$(id -g)"
inside getconf GNU_LIBC_VERSION | tee "$report/libc.txt"
case "$suite" in
  buster) grep -qx 'glibc 2.28' "$report/libc.txt" ;;
  bionic) grep -qx 'glibc 2.27' "$report/libc.txt" ;;
esac
if [[ $TEST_INPUT == published-16 || $TEST_INPUT == candidate ]]; then
  phase preinstall
  docker cp packaging/linux/preflight.sh "$offline:/before-install.sh"
  docker cp "$here/before.sh" "$offline:/check-before.sh"
  inside chmod 644 /before-install.sh /check-before.sh /test.deb
  docker exec -u "$(id -u):$(id -g)" "$offline" sh /check-before.sh | tee "$report/before-install.txt"
fi
phase install
# Only the first historical build kept its two receipts in /usr/share/doc.
data=/usr/share
if [[ $TEST_INPUT == published ]]; then data=/usr/share/doc; fi
install_package(){
  inside dpkg --audit >"$work/before.audit"
  if [[ $TEST_INPUT == published ]]; then
    # The pinned 1.6.12 companion stored its receipts under doc. Explicitly
    # extract those files in this historical compatibility test only.
    inside dpkg --path-include="/usr/share/doc/$name/*" -i /test.deb
  else
    inside dpkg -i /test.deb
  fi
  inside dpkg --audit >"$work/after.audit"
  cmp "$work/before.audit" "$work/after.audit"
  # shellcheck disable=SC2016 # dpkg field identifiers.
  test "$(inside dpkg-query -W -f='${db:Status-Status} ${Architecture} ${Version}' "$name")" = "installed $arch $version"
  inside desktop-file-validate "/usr/share/applications/$name.desktop"
  inside ldd "/opt/$name/electron" > "$work/linkage"
  if grep 'not found' "$work/linkage"; then exit 1; fi
  inside cat /etc/os-release | grep -E '^(ID|NAME|VERSION_ID|VERSION_CODENAME)=' >"$report/os-release"
  inside cat "$data/$name/build.json" >"$report/build.json"
  inside cat "$data/$name/sbom.json" >"$report/sbom.json"
  test "$(sha256sum "$report/sbom.json" | cut -d' ' -f1)" = "$(jq -er '.sbom' "$report/build.json")"
  jq -e --arg src "$source_commit" --arg arch "$arch" --arg v "$version" \
    '.commit==$src and .arch==$arch and .version==$v and .channel=="linux-preview"' "$report/build.json" >/dev/null
  echo "PASS offline dpkg, launcher metadata, linkage and release identity $version"
}
install_package
phase tools
sudo apt-get -qq update
sudo apt-get -qq install -y --no-install-recommends bubblewrap xvfb xauth xdotool python3-fonttools poppler-utils python3-pil | tail -3
# Test harness only. installed.cjs compares its executable to the installed one.
python3 -B packaging/linux/runtime.py "$work/harness"
cp --parents tests/hosted-only.cjs tests/preview-input.cjs tests/linux/installed.cjs \
 "$here/desktop.sh" "$lock" "$work/harness"
# Docker's default seccomp can block Chromium user namespaces. Keep Docker
# restrictions intact. Run the exported rootfs read-only in a fresh offline
# mount, PID, IPC and network namespace, as a regular user. Never expose /home.
desktop(){
  local root
  root=$(mktemp -d "$work/export-XXXXXX")
  # Never reproduce container device nodes. /dev and /proc are private mounts.
  docker export "$offline" | tar --no-same-owner --no-same-permissions \
    --exclude='dev/*' --exclude='proc/*' --exclude='sys/*' --exclude='run/*' \
    --exclude=test.deb --exclude='tmp/indices/*' -xf - -C "$root"
  for folder in opt usr dev tmp proc run; do test ! -L "$root/$folder"; done
  mkdir -p "$root"/{dev,proc,run,tmp}
  chmod 755 "$root"
  sudo chown -hR root:root "$root"
  # X11 also uses abstract Unix sockets. Share an *offline* network
  # namespace with the driver from the start, never the host network.
  timeout 175s sudo /usr/bin/unshare --net -- /usr/bin/setpriv \
    --reuid="$(id -u)" --regid="$(id -g)" --init-groups /usr/bin/env -i \
    PATH=/usr/bin:/bin HOME="$work" LANG=C.UTF-8 GITHUB_SHA="$GITHUB_SHA" \
    GITHUB_ACTIONS="$GITHUB_ACTIONS" RUNNER_ENVIRONMENT="$RUNNER_ENVIRONMENT" \
    xvfb-run -a -s '-screen 0 1280x1024x24 -nolisten tcp -extension MIT-SHM' \
    bash "$here/session.sh" "$root" "$work" "$tag" "$1"
}
phase write
desktop write
phase reinstall
install_package
phase restore
desktop restore
phase documents
cp -R "$work/profile/linux-evidence" "$RUNNER_TEMP/"
evidence="$RUNNER_TEMP/linux-evidence"
cp "$report/sbom.json" "$evidence/sbom.json"
python3 -B tests/linux/verify.py "$evidence"
/usr/bin/python3 -B tests/linux/ofd-check.py
/usr/bin/python3 -B tests/linux/pdf-check.py
cp "$evidence"/{preflight.txt,pdf-check.json,preview.json} "$report/"
phase uninstall
profile="$work/profile/config/$name"
stores(){
  find "$profile" \( -path '*/IndexedDB/*' -o -path '*/Local Storage/*' \) -type f -size +0c -print0 \
    | sort -z | xargs -0 -r sha256sum | sha256sum
}
test -n "$(find "$profile" -path '*/IndexedDB/*' -type f -size +0c -print -quit)"
before=$(stores)
inside dpkg --remove "$name"
inside test ! -e "/opt/$name/electron"
inside test ! -e "/usr/bin/$name"
inside test ! -e "$data/$name/build.json"
inside test ! -e "$data/$name/sbom.json"
inside test ! -e "/usr/share/applications/$name.desktop"
test "$before" = "$(stores)"
echo 'PASS removal preserved synthetic draft stores'
phase complete
