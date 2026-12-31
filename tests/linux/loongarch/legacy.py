"""Build an isolated boot image using Loongnix 20's own kernel, initrd and GRUB."""
from pathlib import Path
import os
import shutil
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from inputs import BASE, fetch, hosted, require

ASSETS = {
    'kernel': ('20/pool/main/l/linux/linux-image-4.19.0-19-loongson-3_4.19.190.8.29-lnd.14_loongarch64.deb',
                 '0d156a9290d326fa74a62c2b96fbbc142812e454a0a83140f270fdbd22f2f1c7'),
    'grub': ('20/pool/main/g/grub2/grub-efi-loongarch64-bin_2.04-lnd.13_loongarch64.deb',
             'd5d4af71fc616f99e3afa0b87d9e7c80a52d8eaa722d7beb6d41e5a482ed415e'),
    'busy20': ('20/pool/main/b/busybox/busybox-static_1.30.1-4.lnd.2_loongarch64.deb',
               '00e8485734619d472da275001572e84c7622f699a16ec0304c05cdd6cf9b2327')
}


def run(*args, **opts):
    subprocess.run(args, check=True, **opts)


def setup_legacy():
    hosted()
    cache = Path(os.environ['RUNNER_TEMP']) / 'loongnix-legacy'
    cache.mkdir(exist_ok=True)
    require(cache.is_dir() and not cache.is_symlink(), 'Unsafe legacy input cache')
    require({p.name for p in cache.iterdir()} <=
            {name + '.deb' for name in ASSETS} | {'QEMU_EFI.fd'}, 'Extra input in legacy cache')
    for name, (url, digest) in ASSETS.items():
        pkg = cache/(name+'.deb')
        fetch(BASE+url, digest, pkg)
        run('dpkg-deb','-x',pkg,name)
    fw=cache/'QEMU_EFI.fd'
    fetch('https://raw.githubusercontent.com/loongson/Firmware/1c55f43743b947e4c327716afc818ac5c65558ce/LoongArchVirtMachine/QEMU_EFI.fd',
          'b375639ebcf7a873d2cab67f0c9c1c6c208fc3f1bcba4083172fa20c4fb7e1ab', fw)
    conf = next(Path('kernel/boot').glob('config-*')).read_text().splitlines()
    for flag in ['USER_NS', 'SECCOMP', 'SECCOMP_FILTER', 'EXT4_FS']:
        require('CONFIG_' + flag + '=y' in conf, 'missing old-world kernel capability ' + flag)
    return fw


def legacy_boot(fw):
    vmlinuz = Path('kernel/boot/vmlinuz-4.19.0-19-loongson-3')
    grub = next(Path('grub').rglob('grubloongarch64-efi.efi'))
    media = Path('esp')
    esp = media/'EFI/BOOT'
    esp.mkdir(parents=True)
    shutil.copy(grub, esp/'BOOTLOONGARCH64.EFI')
    shutil.copy(vmlinuz, media/'vmlinuz')
    shutil.copy('initrd', media/'initrd')
    for part in ('EFI/BOOT','EFI/debian','EFI/loongnix','boot/grub',''):
        target=media/part
        target.mkdir(parents=True,exist_ok=True)
        (target/'grub.cfg').write_text("""echo LA-GRUB
search --file --set=root /vmlinuz
linux /vmlinuz console=ttyS0,115200 loglevel=5 earlycon=uart8250,mmio,0x1fe001e0 panic=1
initrd /initrd
boot
""")
    run('truncate','-s','256M','efi.img')
    run('mkfs.fat','-F','32','efi.img')
    run('mcopy','-i','efi.img','-s',*sorted(media.iterdir()),'::/')
    return ['-bios',fw,'-drive','file=efi.img,if=none,format=raw,readonly=on,id=esp',
            '-device','virtio-blk-pci,drive=esp,bootindex=1']
