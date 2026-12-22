"""Fetch pinned Loongnix fixture inputs. Only the offline VM executes guest binaries."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import quote
import hashlib
import os
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
BASE = 'https://pkg.loongnix.cn/loongnix/'
SUITES = {'loongarch64': '20', 'loong64': '25'}
BOOT = {
 'kernel':('25/pool/main/l/linux/linux-image-6.6.52-loong64_6.6.52-1.13-lnd.16_loong64.deb','fc30d7ba6dff6265f37150574838506697df327796181b951c46d86fb6a62c13'),
 'efi':('25/pool/main/e/edk2/qemu-efi-loongarch64_2025.02-8.lnd.1_all.deb','6f08bd64632131305ddb977bf2203b602a363d12a9673681f150c25c06ac6ca5'),
 'busy25':('25/pool/main/b/busybox/busybox-static_1.37.0-6_loong64.deb','46134dc282bbc13234aa7bd7976c03f9f6d6fe2368edda6f8d38d12c2e4b8549'),
}


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def hosted():
    require(os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted' and
            os.environ.get('GITHUB_ACTIONS') == 'true' and os.getuid() != 0, 'GitHub-hosted runner required')


def sha(file):
    with file.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def fetch(url, expected, file, size=0):
    target = file.with_suffix('.part')
    require(file.parent.is_dir() and not file.is_symlink() and not target.is_symlink(), 'cache type')
    if not file.is_file() or sha(file) != expected:
        subprocess.run(['curl', '--fail', '--silent', '--show-error', '--location',
                        '--proto', '=https', '--proto-redir', '=https', '--max-time', '220',
                        '--connect-timeout', '15', '--retry', '3', '--retry-all-errors',
                        '--max-filesize', str(size or 120_000_000), '-o', str(target), url], check=True)
        require(sha(target) == expected, f'Wrong upstream digest: {file.name}')
        target.replace(file)
    require(not size or file.stat().st_size == size, 'Wrong size: ' + file.name)


def old_kernel():
    # Disposable test system only. AOSC supplies the legacy signal/syscall ABI
    # in a matching module for this exact 16 KiB kernel. Never shipped to users.
    url = ('https://repo.aosc.io/debs/pool/stable/main/l/'
           'linux-kernel-7.1.13_7.1.13-1_loongarch64.deb')
    fetch(url, '5206c04ca0aca9e752f3318dfad8915e70dd2e2f26f68c7d0c8fec3fe48ee35e',
          Path(os.environ['RUNNER_TEMP'])/'aosc-kernel.deb', 375150458)


def sources(arch):
    for name, (location, checksum) in BOOT.items():
        yield 'boot/' + name + '.deb', location, checksum, 0
    for line in (HERE / (arch+'.lock')).read_text().splitlines():
        if line.startswith('#'):
            continue
        checksum, size, location = line.split()
        require(re.fullmatch('[0-9a-f]{64}', checksum) and
                re.fullmatch('pool/main/[a-z0-9+.-]+/[a-z0-9+.-]+/[a-zA-Z0-9+_.~-]+_(?:all|' + arch + ')[.]deb', location)
                and '..' not in location, 'Invalid lock entry ' + location)
        yield 'base/' + Path(location).name, SUITES[arch] + '/' + location, checksum, int(size)


def obtain(arch, dest):
    hosted()
    require(arch in SUITES, 'unknown architecture')
    for item in ('base', 'boot'):
        (dest/item).mkdir(parents=True, exist_ok=True)
    manifest = list(sources(arch))
    require(len(manifest) == len({m[0] for m in manifest}), 'duplicate package')
    seen = {str(p.relative_to(dest)) for p in dest.rglob('*') if not p.is_dir() or p.is_symlink()}
    require(seen <= {m[0] for m in manifest}, 'extra input in cache')
    with ThreadPoolExecutor(max_workers=8) as pool:
        jobs = {pool.submit(fetch, BASE + quote(location), checksum, dest/name, n): name
                for name, location, checksum, n in manifest}
        failed = []
        for index, job in enumerate(as_completed(jobs), 1):
            if job.exception():
                failed.append(jobs[job])
                print(jobs[job], job.exception(), flush=True)
            if index % 50 == 0:
                print(arch, index, 'of', len(jobs), flush=True)
    require(not failed, 'Failed to pin packages: ' + str(failed))
    print('Pinned test packages', arch, len(manifest), flush=True)


if __name__ == '__main__':
    obtain(sys.argv[1], Path(os.environ['RUNNER_TEMP']) / 'loongnix')
    if sys.argv[1] == 'loongarch64':
        old_kernel()
