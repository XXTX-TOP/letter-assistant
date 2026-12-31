#!/bin/busybox sh
# Matching target ABI initramfs. The test disk contains the unmodified target userland.
export PATH=/bin
/bin/busybox --install -s /bin
mount -t devtmpfs none /dev
exec >/dev/console 2>&1
die() {
    echo "LA-FAIL $*"
    sync
    poweroff -f
    exit 1
}
mount -t proc none /proc || die proc
mount -t sysfs none /sys || die sys
echo "LA-BOOT $(uname -m) $(uname -r)"
head -n 15 /proc/cpuinfo
for mod in virtio_ring virtio virtio_pci virtio_blk; do
    if [ -e "/$mod.ko" ]; then insmod "/$mod.ko" || die "$mod"; fi
done
# Only the old-world image has an additional read-only EFI disk.
for n in 1 2 3 4 5; do
    for disk in vda vdb; do
        if test -b "/dev/$disk" && test "$(cat /sys/block/$disk/ro)" = 0; then
            mount -t ext4 "/dev/$disk" /target || die mount
            break 2
        fi
    done
    sleep 1
done
test -f /target/qa/abi || die disk
cd /target || die target
chown -hR 0:0 . || die ownership
for d in dev proc sys; do mount -o move "/$d" "$d" || die bind; done
mkdir -p dev/shm dev/pts run tmp
mount -t devpts devpts dev/pts || die devpts
mount -t tmpfs -o mode=1777,size=512m tmpfs dev/shm || die shm
mount -t tmpfs tmpfs run || die run
chmod 1777 tmp
# A chroot cannot create user namespaces. Boot the disk as the VM's real
# root instead, keeping kernel restrictions and Chromium sandboxing intact.
cd /
exec /bin/busybox switch_root /target /qa/busybox sh /qa/finish.sh
