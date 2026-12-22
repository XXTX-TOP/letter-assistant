#!/bin/sh
# Only inside the throwaway offline rootfs as a non-root fixture identity.
set -eu
test -e /.dockerenv && test "$(id -u)" -ne 0
export LC_ALL=C
dir=$(mktemp -d)
cd "$dir"
arch=$(dpkg --print-architecture)
case "$arch" in amd64) other=arm64 ;; arm64) other=amd64 ;; *) exit 1 ;; esac
before=$(sha256sum /var/lib/dpkg/status)
check() { /bin/sh /before-install.sh --check-deb "$1"; }
reject() {
    if check "$1" > result; then echo "wrongly accepted $2"; exit 1; fi
    grep -Fxq "$2" result || { cat result; exit 1; }
}
fixture() {
    mkdir -p tiny/DEBIAN
    printf '%s\n' "Package: $1" "Version: 1.0" "Architecture: $2" \
        'Maintainer: Synthetic <synthetic@example.invalid>' "Depends: $3" 'Description: Synthetic test' >tiny/DEBIAN/control
    # This must never run. No scripts, payloads or hooks are loaded to check a package.
    printf '%s\n' '#!/bin/sh' 'exit 1' >tiny/DEBIAN/preinst
    chmod 755 tiny/DEBIAN/preinst
    dpkg-deb --build tiny "check package.deb" >/dev/null
    reject "check package.deb" "$4"
}
name=letter-assistant-preview
fixture other-sample "$arch" 'libc6 (>= 2.25), zlib1g' 'package=wrong-package'
fixture "$name" "$other" 'libc6 (>= 2.25), zlib1g' 'package=wrong-architecture'
fixture "$name" "$arch" 'libc6 (>= 20.0), zlib1g' 'package=unknown-libc-requirement'
fixture "$name" "$arch" 'libc6 (>= 2.25), no-such-fixture-package' 'missing=no-such-fixture-package'
fixture "$name" "$arch" 'libc6 (>= 2.25), zlib1g (>= 90.0)' 'dependencies=unknown-format'
ln -s /test.deb ./linked.deb
reject ./linked.deb 'package=unreadable'
printf 'invalid\n' > ./not.deb
reject ./not.deb 'package=wrong-package'
check /test.deb >result || { cat result; exit 1; }
grep -Fxq 'package=dependencies-found' result
grep -Fxq 'runtime=not-tested' result
test "$before" = "$(sha256sum /var/lib/dpkg/status)"
cat result
echo 'PASS before install; 7 rejections; package database unchanged'
