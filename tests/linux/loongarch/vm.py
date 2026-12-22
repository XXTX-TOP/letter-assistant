"""Networkless LoongArch system emulation on a disposable GitHub runner."""
import gzip
import os
from pathlib import Path
import shutil
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from inputs import HERE, SUITES, hosted, require, sha

ROOT = HERE.parents[2]


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def kernel_initrd(boot):
    for pkg in ('busy25', 'kernel', 'efi'):
        run('dpkg-deb', '-x', boot/(pkg+'.deb'), pkg)
    # Follow arch/loongarch/boot/Makefile in the 6.6 source. The distribution
    # packages a gzipped ELF and QEMU's UEFI expects its flat EFI payload.
    vmlinuz = next(Path('kernel/boot').glob('vmlinuz-*'))
    Path('kernel.elf').write_bytes(gzip.decompress(vmlinuz.read_bytes()))
    tool = shutil.which('loongarch64-linux-gnu-objcopy') or shutil.which('llvm-objcopy')
    run(tool, '-O', 'binary', '-S', *('--remove-section=' + n for n in
        ('.comment', '.note', '.options', '.note.gnu.build-id')), 'kernel.elf', 'kernel.efi')
    initrd = Path('rd')
    for name in ('sys', 'proc', 'dev', 'target', 'bin'):
        (initrd/name).mkdir(parents=True, exist_ok=True)
    shutil.copy(next(Path('busy25').rglob('busybox')), initrd/'bin/busybox')
    shutil.copy(HERE/'init.sh', initrd/'init')
    (initrd/'init').chmod(0o755)
    module, = Path('kernel').rglob('virtio_blk.ko*')
    dst = initrd/'virtio_blk.ko'
    if module.suffix == '.ko':
        shutil.copyfile(module, dst)
    else:
        with dst.open('wb') as out:
            run({'.xz':'xz', '.gz':'gzip', '.zst':'zstd'}[module.suffix], '-dc', module, stdout=out)
    with Path('initrd').open('wb') as cp:
        run('cpio', '-o', '-H', 'newc', '--owner=0:0', cwd=initrd, stdout=cp,
            input=''.join(str(f.relative_to(initrd))+'\n' for f in sorted(initrd.rglob('*'))).encode())
    return next(Path('efi').rglob('QEMU_EFI.fd'))


def data_disk(arch, cache, deb):
    system = Path('system')
    qa = system/'qa'
    for name in ('dev','proc','sys','tmp','qa/tests/linux','qa/engine','qa/base'):
        (system/name).mkdir(parents=True, exist_ok=True)
    # Extract only pinned distribution archives as an unprivileged user to
    # seed dpkg bootstrap. No maintainer scripts are executed on the host.
    for pkg in sorted((cache/'base').glob('*.deb')):
        run('dpkg-deb', '-x', pkg, system)
        os.link(pkg, qa/'base'/pkg.name)
    if arch == 'loong64':
        for key in ('bin', 'sbin', 'lib', 'lib64'):
            if not (system/key).is_symlink() and not (system/key).exists():
                (system/key).symlink_to('usr/'+key)
    (qa/'abi').write_text(arch+'\n')
    (qa/'commit').write_text(os.environ['GITHUB_SHA']+'\n')
    shutil.copy(HERE/'session.sh', qa/'session.sh')
    for name in ('hosted-only.cjs', 'preview-input.cjs', 'linux/installed.cjs'):
        shutil.copy(ROOT/'tests'/name, qa/'tests'/name)
    shutil.copytree('runtime', qa/'engine', dirs_exist_ok=True)
    (qa/'engine/chrome-sandbox').unlink(missing_ok=True)
    os.link(deb, qa/'preview.deb')
    (qa/'SHA256SUMS').write_text(sha(deb)+'  /qa/preview.deb\n')
    run('truncate', '-s', '5G', 'vm.img')
    run('mke2fs', '-Fq', '-t', 'ext4', '-b', '4096', '-d', system, 'vm.img')


def emulate(arch, fw):
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'LANG') if k in os.environ}
    args = ['qemu-system-loongarch64', '-M', 'virt', '-accel', 'tcg', '-m', '4096', '-smp', '3',
            '-nographic', '-no-reboot', '-monitor', 'none', '-nic', 'none',
            '-bios', fw, '-kernel', 'kernel.efi', '-initrd', 'initrd',
            '-append', 'console=ttyS0,115200 loglevel=4 panic=1',
            '-drive', 'file=vm.img,format=raw,if=virtio,cache=unsafe']
    print('Starting isolated system', arch, flush=True)
    with open('serial.log', 'wb') as out:
        try:
            result = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT,
                                    env=env, timeout=1500)
        finally:
            log = Path('serial.log').read_text(errors='replace')
            for line in log.splitlines()[-105:]:
                if 'PROGRESS CODE' not in line:
                    print('guest:', line[:450])
    require(result.returncode == 0 and 'LA-FAIL' not in log, 'VM execution failed')
    for marker in ['LA-BASE-READY', 'LA-INSTALLED', 'LA-REINSTALLED', 'LA-LAUNCH', 'LA-REMOVE', 'LA-DONE']:
        require(log.splitlines().count(marker) == 1, 'Missing or duplicate receipt ' + marker)

    out = Path('linux-evidence')
    out.mkdir(exist_ok=True)
    for name in ('write.docx', 'restore.docx', 'unsigned.ofd', 'notice.pdf', 'photos.pdf', 'preview.json'):
        run('debugfs', '-R', 'dump /home/tester/private/linux-evidence/'+name+' '+str(out/name), 'vm.img')
        require((out/name).stat().st_size > 0, 'missing ' + name)
    run('debugfs', '-R', 'dump /qa/preflight.txt linux-evidence/preflight.txt', 'vm.img')
    run(sys.executable, '-IB', ROOT/'tests/linux/verify.py', out)


if __name__ == '__main__':
    hosted()
    arch = sys.argv[1]
    require(arch in SUITES, 'unsupported world')
    os.chdir(os.environ['RUNNER_TEMP'])
    cache = Path('loongnix')
    fw = kernel_initrd(cache/'boot')
    deb, = list(Path('debs').glob('*.deb'))
    data_disk(arch, cache, deb)
    emulate(arch, fw)
