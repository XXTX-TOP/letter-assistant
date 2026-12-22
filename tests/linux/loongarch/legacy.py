"""Build an isolated boot image using Loongnix 20's own kernel, initrd and GRUB."""
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from inputs import BASE, HERE, fetch, hosted, require

ASSETS = {
    'kernel20': ('20/pool/main/l/linux/linux-image-4.19.0-19-loongson-3_4.19.190.8.29-lnd.14_loongarch64.deb',
                 '0d156a9290d326fa74a62c2b96fbbc142812e454a0a83140f270fdbd22f2f1c7'),
    'grub': ('20/pool/main/g/grub2/grub-efi-loongarch64-bin_2.04-lnd.13_loongarch64.deb',
             'd5d4af71fc616f99e3afa0b87d9e7c80a52d8eaa722d7beb6d41e5a482ed415e'),
    'busy20': ('20/pool/main/b/busybox/busybox-static_1.30.1-4.lnd.2_loongarch64.deb',
               '00e8485734619d472da275001572e84c7622f699a16ec0304c05cdd6cf9b2327')
}


def run(*args, **opts):
    subprocess.run(args, check=True, **opts)


def legacy(probe=False):
    hosted()
    for name, (url, digest) in ASSETS.items():
        fetch(BASE+url, digest, Path(name+'.deb'))
        run('dpkg-deb','-x',name+'.deb',name)
    fw=Path('QEMU_EFI.fd')
    fetch('https://raw.githubusercontent.com/loongson/Firmware/1c55f43743b947e4c327716afc818ac5c65558ce/LoongArchVirtMachine/QEMU_EFI.fd',
          'b375639ebcf7a873d2cab67f0c9c1c6c208fc3f1bcba4083172fa20c4fb7e1ab', fw)
    kernel=Path('kernel20')
    conf=next((kernel/'boot').glob('config-*')).read_text()
    print('Loongnix 20 configuration:',re.findall(
          '^CONFIG_(?:QEMU.*|EFI.*|EXT4_FS|SECCOMP.*|USER_NS|NAMESPACES|VIRTIO.*|SERIAL_8250_CONSOLE|DEVTMPFS|BLK_DEV_INITRD)=.',conf,re.M),flush=True)
    print([p.name for p in (kernel/'boot').iterdir()])
    vmlinuz=next((kernel/'boot').glob('vmlinuz-*'))
    grub=next(Path('grub').rglob('grubloongarch64-efi.efi'))
    run('file',vmlinuz,grub,fw)
    rd=Path('rd')
    for folder in ['sys','proc','dev','target','bin']:
        (rd/folder).mkdir(parents=True,exist_ok=True)
    shutil.copy(next(Path('busy20').rglob('busybox')),rd/'bin/busybox')
    mods={x.stem.replace('-','_'):x for x in kernel.rglob('*.ko')}
    order=[]
    def add(name):
        if name in order or name not in mods:
            return
        depends=subprocess.check_output(['modinfo','-F','depends',mods[name]],text=True).strip()
        for dep in depends.split(','):
            if dep:
                add(dep.replace('-','_'))
        shutil.copyfile(mods[name],rd/(name+'.ko'))
        order.append(name)
    for name in ['virtio_pci','virtio_blk','crc32c_generic','ext4']:
        add(name)
    print('Loongnix 20 boot modules:',order,flush=True)
    init=(HERE/'init.sh').read_text()
    init=re.sub('for mod in [^;]+;', 'for mod in '+' '.join(order)+';',init)
    if probe:
        init=init.split('for n in 1 2 3 4 5;')[0]+"""ls /dev/vd*
test -e /proc/self/ns/user || die 'no user namespace support'
echo LA-LEGACY-OK
poweroff -f
"""
    (rd/'init').write_text(init)
    (rd/'init').chmod(0o755)
    media=Path('esp')
    esp=media/'EFI/BOOT'
    esp.mkdir(parents=True)
    shutil.copy(grub,esp/'BOOTLOONGARCH64.EFI')
    shutil.copy(vmlinuz,media/'vmlinuz')
    with (media/'initrd').open('wb') as cp:
        run('cpio','-o','-H','newc','--owner=0:0',cwd=rd,stdout=cp,
            input=''.join(str(f.relative_to(rd))+'\n' for f in sorted(rd.rglob('*'))).encode())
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


if __name__=='__main__':
    hosted()
    os.chdir(os.environ['RUNNER_TEMP'])
    boot=legacy(probe=True)
    cmd=['qemu-system-loongarch64','-M','virt','-accel','tcg','-m','4096','-smp','3',
         '-nographic','-no-reboot','-nic','none','-monitor','none',*boot]
    with open('legacy.log','wb') as out:
        try:
            subprocess.run(cmd,stdin=subprocess.DEVNULL,stdout=out,stderr=subprocess.STDOUT,timeout=100)
        except subprocess.TimeoutExpired:
            print('Boot timeout',flush=True)
    log=re.sub(r'\x1b\[[0-9;?]*[a-zA-Z]','',Path('legacy.log').read_text(errors='replace'))
    print(log[:600],log[-2100:],flush=True)
    require('LA-LEGACY-OK' in log and 'LA-FAIL' not in log,'Legacy kernel launch failed')
