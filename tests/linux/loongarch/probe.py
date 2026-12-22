"""Inspect public ports and a minimal LoongArch VM only on a disposable GitHub VM."""
import hashlib, os, sys, subprocess, zipfile, shutil, re
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

BASE='https://pkg.loongnix.cn/loongnix/'
PKG={
 'kernel':('25/pool/main/l/linux/linux-image-6.6.52-loong64_6.6.52-1.13-lnd.16_loong64.deb','fc30d7ba6dff6265f37150574838506697df327796181b951c46d86fb6a62c13'),
 'efi':('25/pool/main/e/edk2/qemu-efi-loongarch64_2025.02-8.lnd.1_all.deb','6f08bd64632131305ddb977bf2203b602a363d12a9673681f150c25c06ac6ca5'),
 'busy25':('25/pool/main/b/busybox/busybox-static_1.37.0-6_loong64.deb','46134dc282bbc13234aa7bd7976c03f9f6d6fe2368edda6f8d38d12c2e4b8549'),
 'busy20':('20/pool/main/b/busybox/busybox-static_1.30.1-4.lnd.2_loongarch64.deb','00e8485734619d472da275001572e84c7622f699a16ec0304c05cdd6cf9b2327'),
 'lib20':('20/pool/main/g/glibc/libc6_2.28-10.lnd.38_loongarch64.deb','15e8d179b8ff024e68af9ba74db5eb0f0527e59e64867c7f93554e5f72043220'),
 'lib25':('25/pool/main/g/glibc/libc6_2.41-13.lnd.1_loong64.deb','8981032e5aeccefbebe960ccb23e0d4e72bfb39082d5ca24f0d0e566c52f887f'),
 'new':('https://github.com/darkyzhou/electron-loong64/releases/download/v43.7.7/electron-v43.7.7-linux-loong64.zip','cdd64fb1365ba965c36055622f4eecad6e30fb81f5a3b2a81eca4995a8ef8875'),
 'old':('https://github.com/FusionSync/electron-loong64/releases/download/v37.2.2-loong64/electron-v37.2.2-linux-loong64.zip','6d3e8085883726128b255bff511d3afb4e6adaacce30dfa8af416ad8cd434e96')
}
def info(*args):
 return subprocess.check_output(args,text=True,errors='replace')
def fetch(k):
 url,expected=PKG[k]
 url=url if url.startswith('https:') else BASE+url
 file=Path(k+'.asset')
 r=subprocess.run(['curl','--proto','=https','--proto-redir','=https','--fail','--silent','--show-error','--location','--retry','1','--max-time','140','--connect-timeout','15','--max-filesize','210000000','-o',str(file),'-w','%{http_code} %{size_download} %{speed_download}',url],text=True,capture_output=True)
 if r.returncode or hashlib.sha256(file.read_bytes()).hexdigest()!=expected:
  print(k,'FAIL',r.stdout,r.stderr[:125],flush=True);return
 print(k,'OK',r.stdout,flush=True)
 if k not in ('new','old'):
  subprocess.run(['dpkg-deb','-x',file,k],check=True)
  if k=='kernel':
   print('kernel',info('file',*Path('kernel/boot').glob('vm*')))
   print('config',re.findall(r'^CONFIG_(?:VIRTIO.*|LOONGARCH.*|COMPAT.*|USER_NS|DEVTMPFS|EFI_STUB|BLK_DEV_INITRD|KALLSYMS|EXT4_FS|KPROBES|9P_FS|SERIAL_8250_CONSOLE|BLK_DEV_RAM|INITRAMFS.*)=.',next(Path('kernel/boot').glob('config*')).read_text(),re.M))
  if k=='efi':print('firmware',[str(p) for p in Path(k).rglob('*.fd')])
  if k.startswith('lib'): print(k,'ld',[(str(p),str(p.readlink()) if p.is_symlink() else 'file') for p in Path(k).rglob('ld*.so*')][:10])
  return k
 with zipfile.ZipFile(file) as z:
  for item in z.infolist():
   if item.filename.endswith('.so') or item.filename.endswith('.so.1'):
    v=Path(k+'.lib')
    v.write_bytes(z.read(item))
    s=info('readelf','-WdhV',v)
    print(k,item.filename,'flags',hex(int.from_bytes(v.read_bytes()[48:52],'little')),'links',re.findall(r'Shared library: \[(.*?)\]',s),'versions',re.findall(r"Name: (GLIBC[0-9A-Z_.]+|CXXABI_[0-9.]+)",s.split('Version needs section')[-1])[:24])
  print(k,'zip',z.namelist()[:21],len(z.namelist()))
  for item in z.infolist():
   if not item.filename.endswith(('/electron','/electron-bin')) and item.filename!='electron':continue
   if item.file_size>520000000:raise ValueError('oversized')
   binary=Path(k+'.elf')
   with z.open(item) as src,binary.open('wb') as dst:shutil.copyfileobj(src,dst)
   req=info('readelf','-WV',binary).split('Version needs section')[-1]
   print(k,info('file',binary),[l for l in info('readelf','-h',binary).splitlines() if 'Flags:' in l],re.findall(r'Shared library: \[(.*?)\]',info('readelf','-d',binary)))
   for n in ('GLIBC','GLIBCXX','CXXABI','NSS','NSPR'):
    print(k,n,max([tuple(map(int,x.split('.'))) for x in re.findall('Name: '+n+r'_([0-9.]+)',req)],default=None))
   print(k,'license', [s for s in z.namelist() if 'LICENSE' in s],'version',[z.read(s)[:38] for s in z.namelist() if s=='version'])
   return k
def boot():
 import gzip
 from tempfile import TemporaryDirectory
 root=Path('root')
 for f in ('dev','proc','sys','bin','tmp','ow','nw'):(root/f).mkdir(parents=True,exist_ok=True)
 for ver,loc in [(20,'ow'),(25,'nw')]:
  box=next(Path('busy'+str(ver)).rglob('busybox'))
  shutil.copy(box,root/loc/'busybox')
  shutil.copytree('lib'+str(ver),root/loc,symlinks=True,dirs_exist_ok=True)
 (root/'nw/lib64').symlink_to('usr/lib64')
 (root/'nw/lib').symlink_to('usr/lib')
 shutil.copy(root/'nw/busybox',root/'bin/busybox')
 (root/'init').write_text("""#!/bin/busybox sh
export PATH=/bin
/bin/busybox --install -s /bin
/bin/busybox mount -t devtmpfs none /dev
exec >/dev/console 2>&1
echo LA_READY
mount -t proc none /proc
mount -t sysfs none /sys
uname -a
cat /proc/cpuinfo | head -13
for i in /ow /nw; do
  echo test "$i"
  chroot "$i" /busybox sh -ec '/busybox uname -a; /busybox ls -l /; /busybox echo done'
  echo RESULT "$?"
done
chroot /ow /lib64/ld.so.1 --list /lib/loongarch64-linux-gnu/libc.so.6
chroot /nw /lib64/ld-linux-loongarch-lp64d.so.1 --version
echo LA_END
poweroff -f
""")
 (root/'init').chmod(0o755)
 subprocess.run('find . | cpio -o -H newc --owner=0:0 >../initramfs',shell=True,cwd=root,check=True)
 fw=next(p for p in Path('efi').rglob('*.fd') if not p.is_symlink() and 'VARS' not in p.name)
 kern=next(Path('kernel/boot').glob('vm*'))
 Path('kernel.elf').write_bytes(gzip.decompress(kern.read_bytes()))
 # Linux arch/loongarch/boot/Makefile, vmlinux.efi target.
 objcopy=shutil.which('loongarch64-linux-gnu-objcopy') or shutil.which('llvm-objcopy') or next(Path('/usr/bin').glob('llvm-objcopy-*'))
 subprocess.run([objcopy,'-O','binary','-S',*['--remove-section='+s for s in ('.comment','.note','.options','.note.gnu.build-id')],'kernel.elf','kernel.bin'],check=True)
 print('head',Path('kernel.bin').read_bytes()[:48], info('readelf','-h','kernel.elf')[:432])
 print('modules', [str(p) for p in Path('kernel').rglob('*virtio_blk*')])
 print('compat', [str(p) for p in Path('kernel').rglob('*ow_syscall*')])
 print('kernel relevant',re.findall(r'^CONFIG_(?:.*OW_.*|.*COMPAT.*|.*OLD.*|.*SYSCALL.*|.*KVM.*|.*LEGACY.*|.*LSX.*|.*QEMU.*)=y',next(Path('kernel/boot').glob('config*')).read_text(),re.M)[:56])
 print('kernel.bin',info('file','kernel.bin'),'fw',fw.stat().st_size,flush=True)
 args=['qemu-system-loongarch64','-M','virt','-smp','2','-m','2048','-accel','tcg','-nographic','-no-reboot','-nic','none','-monitor','none','-kernel','kernel.bin','-initrd','initramfs','-append','console=ttyS0,115200 loglevel=7 earlycon=uart8250,mmio,0x1fe001e0 panic=1']
 for mode in ['firmware']:
  with open('qemu.txt','w') as out:
   try:subprocess.run(args+(['-bios',str(fw)] if mode=='firmware' else []),stdout=out,stderr=subprocess.STDOUT,timeout=45)
   except subprocess.TimeoutExpired:print('timeout')
  text=Path('qemu.txt').read_text(errors='replace')
  print('VM',mode,text[-3600:])
  if 'LA_END' in text:
   if text.count('RESULT 0')!=2:sys.exit('Guest userspace did not run')
   return
 sys.exit('No boot')
if __name__=='__main__':
 if os.environ.get('RUNNER_ENVIRONMENT')!='github-hosted' or os.getuid()==0:sys.exit('hosted non-root only')
 os.chdir(os.environ['RUNNER_TEMP'])
 PKG.pop('old'); PKG.pop('new')
 with ThreadPoolExecutor(6) as pool: ok=list(pool.map(fetch,PKG))
 if not set(PKG)-set(ok):boot()
 else:sys.exit('Source eligibility incomplete')
