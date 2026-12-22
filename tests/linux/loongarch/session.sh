#!/bin/bash
# Only ever copied to a one-use Loongnix VM. Never run these bootstrap steps on a host.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
test "$(id -u)" = 0
test -f /qa/abi
test -d /qa/base
export DEBIAN_FRONTEND=noninteractive HOME=/root LANG=C LC_ALL=C TERM=dumb
cd /
arch=$(cat /qa/abi)
test "$(dpkg --print-architecture)" = "$arch"
test "$(uname -m)" = loongarch64
test "$(wc -l </proc/net/dev)" -eq 3 && grep -q 'lo:' /proc/net/dev
echo "LA-DPKG $arch $(getconf GNU_LIBC_VERSION)"
printf '127.0.0.1 localhost loong-ci\n' >/etc/hosts
hostname loong-ci
mkdir -p /var/lib/dpkg/{updates,parts,info,alternatives,triggers} /var/log /root /run/lock /etc/alternatives
touch /var/lib/dpkg/{status,available}
for entry in passwd group; do
    if ! test -s "/etc/$entry"; then cp "/usr/share/base-passwd/$entry.master" "/etc/$entry"; fi
done
if ! command -v awk >/dev/null; then ln -s mawk /usr/bin/awk; fi
ldconfig
printf '#!/bin/sh\nexit 101\n' >/usr/sbin/policy-rc.d
chmod +x /usr/sbin/policy-rc.d
echo 'LA-BOOTSTRAP'
# As in debootstrap, Pre-Depends cannot be ordered until the first unpack of
# the distribution itself. No application packages are in /qa/base.
dpkg --no-triggers --force-depends --force-confold --unpack /qa/base/*.deb >/qa/base.log 2>&1 || {
    grep -E 'error|not found|failed|fatal' /qa/base.log | tail -50
    tail -35 /qa/base.log
    exit 1
}
echo 'LA-CONFIGURE'
dpkg --force-confold --configure -a >/qa/configure.log 2>&1 || {
    grep -E 'error|not found|failed|fatal' /qa/configure.log | head -40
    tail -30 /qa/configure.log
    exit 1
}
test -z "$(dpkg --audit)"
echo 'LA-BASE-READY'
name=letter-assistant-preview
deb=/qa/preview.deb
test "$(dpkg-deb -f "$deb" Architecture)" = "$arch"
sha256sum -c /qa/SHA256SUMS
# This and all later operations use the normal target dpkg, without overrides.
dpkg --install "$deb"
test "$(dpkg-query -W -f='${db:Status-Status}' "$name")" = installed
test "$(dpkg-query -W -f='${Architecture}' "$name")" = "$arch"
test -z "$(find "/opt/$name" -perm /6000 -type f)"
cp "/usr/share/$name/build.json" /qa/installed.json
echo 'LA-INSTALLED'
useradd -m -s /bin/bash -U tester
home=/home/tester
mkdir -p "$home"/{Downloads,config,cache,data,run,private}
chown -R tester:tester "$home"
chmod 700 "$home/run"
desktop=(setpriv --reuid tester --regid tester --init-groups -- env -i PATH=/usr/bin:/bin
   LANG=C.UTF-8 HOME="$home" USER=tester XDG_RUNTIME_DIR="$home/run"
   XDG_CONFIG_HOME="$home/config" XDG_CACHE_HOME="$home/cache" XDG_DATA_HOME="$home/data"
   RUNNER_TEMP="$home/private" GITHUB_SHA="$(cat /qa/commit)" GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted)
cd /qa
"${desktop[@]}" unshare --user --map-root-user true
"${desktop[@]}" /usr/bin/letter-assistant-preview --preflight | tee preflight.txt
for check in "arch=$arch" userns=available x11_bridge=ok linkage=ok; do grep -Fqx "$check" preflight.txt; done
run_editor() {
    echo "LA-EDITOR $1"
    "${desktop[@]}" timeout 540s xvfb-run -a dbus-run-session -- /qa/engine/electron /qa/tests/linux/installed.cjs "$1"
}
run_editor write
profile="$home/config/$name"
stores(){
    find "$profile" \( -path '*/IndexedDB/*' -o -path '*/Local Storage/*' \) -type f -size +0c -print0 |
        sort -z | xargs -0 -r sha256sum | sha256sum
}
remove() {
    test -n "$(find "$profile" -path '*/IndexedDB/*' -type f -size +0c -print -quit)"
    before=$(stores)
    dpkg --remove "$name"
    test ! -e "/opt/$name/electron" && test ! -e "/usr/bin/$name"
    test "$before" = "$(stores)"
}
remove
dpkg --install "$deb"
echo 'LA-REINSTALLED'
run_editor restore
echo 'LA-LAUNCH'
"${desktop[@]}" timeout 210s xvfb-run -a dbus-run-session -- bash -eu -c '
   /usr/bin/letter-assistant-preview &
   pid=$!
   win=$(xdotool search --sync --onlyvisible --name "工作联系函助手" | head -1)
   xdotool windowfocus "$win"
   xdotool key ctrl+w
   wait "$pid"
'
remove
echo 'LA-REMOVE'
