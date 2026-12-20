#!/bin/bash
# GitHub-hosted, synthetic, non-publishing test of the *public* installer.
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
tag=$(readlock '.tag')
version=$(readlock '.version')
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
  printf '### %s / %s\n\nTest commit `%s` · published %s · exit %d · last stage %s\n\nImage `%s`\n\nHost kernel %s. Community rootfs only. No UOS/Kylin certification.\n' \
    "$suite" "$arch" "$GITHUB_SHA" "$tag" "$rc" "$(cat "$report/stage")" "$image" "$(uname -r)" >>"$GITHUB_STEP_SUMMARY"
  exit "$rc"
}
trap cleanup EXIT
phase download
name=letter-assistant-preview
file="${name}_${version}_${arch}.deb"
url="https://github.com/$GITHUB_REPOSITORY/releases/download/$tag"
fetch(){ curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --max-time 240 -o "$2" "$1"; }
fetch "$url/SHA256SUMS.txt" "$work/SHA256SUMS.txt"
echo "$(readlock '.sums')  $work/SHA256SUMS.txt" | sha256sum -c -
expected=$(awk -v file="$file" '$2==file {print $1}' "$work/SHA256SUMS.txt")
[[ $expected =~ ^[0-9a-f]{64}$ ]]
fetch "$url/${file/+/%2B}" "$work/$file"
echo "$expected  $work/$file" | sha256sum -c -
test "$(dpkg-deb -f "$work/$file" Version)" = "$version"
test "$(dpkg-deb -f "$work/$file" Architecture)" = "$arch"
jq -n --arg source "$(readlock '.commit')" --arg test "$GITHUB_SHA" --arg suite "$suite" \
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
  isolation+=(--tmpfs '/sys:ro,nosuid,nodev,noexec')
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
install_package(){
  inside dpkg --audit >"$work/before.audit"
  inside dpkg -i /test.deb
  inside dpkg --audit >"$work/after.audit"
  cmp "$work/before.audit" "$work/after.audit"
  # shellcheck disable=SC2016 # dpkg field identifiers.
  test "$(inside dpkg-query -W -f='${db:Status-Status} ${Architecture} ${Version}' "$name")" = "installed $arch $version"
  inside desktop-file-validate "/usr/share/applications/$name.desktop"
  inside ldd "/opt/$name/electron" > "$work/linkage"
  if grep 'not found' "$work/linkage"; then exit 1; fi
  inside cat /etc/os-release | grep -E '^(ID|NAME|VERSION_ID|VERSION_CODENAME)=' >"$report/os-release"
  inside cat "/usr/share/doc/$name/build.json" >"$report/build.json"
  jq -e --arg src "$(readlock '.commit')" --arg arch "$arch" --arg v "$version" \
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
  timeout 175s xvfb-run -a bash "$here/session.sh" "$root" "$work" "$tag" "$1"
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
inside test ! -e "/usr/share/applications/$name.desktop"
test "$before" = "$(stores)"
echo 'PASS removal preserved synthetic draft stores'
phase complete
