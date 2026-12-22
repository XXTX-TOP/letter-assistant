"""Pin and audit the Linux desktop runtime. Build-time only, never used on end-user machines."""
from hashlib import sha256
import os
from pathlib import Path
import platform
import re
import stat
import subprocess
import sys
from zipfile import ZipFile

VERSION = '45.8.2'
# Official linux ZIP assets, pinned independently of the network response.
PLATFORMS = {
    'amd64': ('x86_64', 'x64', 62, 'fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3'),
    'arm64': ('aarch64', 'arm64', 183, '95495383472fad0dd0ad369db46ec53b59ec74b47ce44efc3f67011b8b31eecc'),
    # The community ports share a ZIP basename and machine ID. Never identify
    # either ABI from uname, process.arch or the name of an upstream release.
    'loongarch64': ('loongarch64', 'loong64', 258, 'e0c756ca8a66dde3bece6ad902f152f539365ce7442d6353871d7c54d1c0f47b'),
    'loong64': ('loongarch64', 'loong64', 258, 'cdd64fb1365ba965c36055622f4eecad6e30fb81f5a3b2a81eca4995a8ef8875'),
}
LOONG = {
    'loongarch64': dict(flags=0x03, loader='/lib64/ld.so.1', glibc=(2, 28),
                        version='31.7.7'),
    'loong64': dict(flags=0x43, loader='/lib64/ld-linux-loongarch-lp64d.so.1', glibc=(2, 38),
                    version='43.7.7', port='darkyzhou/electron-loong64', tag='v43.7.7'),
}


def version_for(arch):
    return LOONG[arch]['version'] if arch in LOONG else VERSION


def url_for(arch):
    if arch == 'loongarch64':
        version = version_for(arch)
        return f'https://ftp.loongnix.cn/electron/LoongArch/v{version}/electron-v{version}-linux-loong64.zip'
    port = LOONG.get(arch, {'port':'electron/electron', 'tag':'v'+VERSION})
    return (f"https://github.com/{port['port']}/releases/download/{port['tag']}/"
            f"electron-v{version_for(arch)}-linux-{PLATFORMS[arch][1]}.zip")



def require(condition, error):
    if not condition:
        raise ValueError(error)


def digest(file):
    h = sha256()
    with file.open('rb') as f:
        for block in iter(lambda: f.read(1048576), b''):
            h.update(block)
    return h.hexdigest()


def target(cross=None):
    require(sys.platform == 'linux', 'Debian-based Linux builder required')
    if cross is not None:
        require(cross in LOONG and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted'
                and os.environ.get('GITHUB_ACTIONS') == 'true', 'Only hosted LoongArch packaging is supported')
        return cross
    arch = subprocess.check_output(['dpkg', '--print-architecture'], text=True).strip()
    require(arch in PLATFORMS and platform.machine() == PLATFORMS[arch][0], 'Native amd64 or arm64 builder required')
    return arch


def download(arch, folder):
    expected = PLATFORMS[arch][3]
    url = url_for(arch)
    file = folder/url.rsplit('/', 1)[-1]
    if not file.exists():
        subprocess.run(['curl', '-fsSL', '--proto', '=https', '--proto-redir', '=https',
                        '--max-time', '240', '--retry', '2', '-o', str(file), url], check=True)
    require(file.is_file() and not file.is_symlink() and digest(file) == expected, 'Electron distribution SHA-256 mismatch')
    print(f'Electron {version_for(arch)} {arch} SHA-256 {expected}', flush=True)
    return file


def extract(archive, directory, arch=None):
    directory.mkdir()
    with ZipFile(archive) as z:
        for item in z.infolist():
            path = Path(item.filename)
            mode = item.external_attr >> 16
            require(not path.is_absolute() and '..' not in path.parts and not stat.S_ISLNK(mode), 'Unsafe runtime ZIP path')
            if item.is_dir():
                continue
            try_path = directory/path
            require(not try_path.exists(), 'Duplicate archive entry')
            z.extract(item, directory)
            try_path.chmod(0o755 if mode & 0o111 else 0o644)
    require((directory/'version').read_text().strip() == version_for(arch), 'Electron version mismatch')
    for filename in ('electron', 'LICENSE', 'LICENSES.chromium.html', 'icudtl.dat', 'locales/zh-CN.pak'):
        require((directory/filename).is_file(), f'Missing {filename}')


def audit(directory, arch):
    # Read requirements directly from ELF version-needs, not host ldd versions.
    found = {}
    for path in sorted(directory.rglob('*')):
        if not path.is_file():
            continue
        with path.open('rb') as f:
            header = f.read(64)
        if not header.startswith(b'\x7fELF'):
            continue
        require(header[4:6] == b'\x02\x01' and int.from_bytes(header[18:20], 'little') == PLATFORMS[arch][2],
                f'Mixed architecture at {path.name}')
        if arch in LOONG:
            require(int.from_bytes(header[48:52], 'little') == LOONG[arch]['flags'],
                    f'Wrong LoongArch object ABI at {path.name}')
        info = subprocess.check_output(['readelf', '--version-info', '--wide', str(path)],
                                       env={**os.environ, 'LC_ALL': 'C'}, text=True)
        needs = info.partition('Version needs section')[2]
        for key, version in re.findall(r'Name: (GLIBC|GLIBCXX|CXXABI)_([0-9]+(?:[.][0-9]+)+)(?=\s|$)', needs):
            ver = tuple(map(int, version.split('.')))
            if ver > found.get(key, ((), ''))[0]:
                found[key] = (ver, path.name)
    require('GLIBC' in found, 'No glibc evidence')
    limits = {key: ('.'.join(map(str, value)), name) for key, (value, name) in found.items()}
    print('ELF ABI', arch, limits, flush=True)
    return found


if __name__ == '__main__':
    architecture = target(*sys.argv[2:])
    base = Path(sys.argv[1]).resolve()
    archive = download(architecture, base)
    destination = base/'runtime'
    with ZipFile(archive) as package:
        for i in package.infolist():
            with package.open(i) as f:
                header = f.read(64)
            if header.startswith(b'\x7fELF'):
                print('ELF',i.filename,header[18:20].hex(), header[48:52].hex())
    extract(archive, destination, architecture)
    for file in [destination/'electron',*destination.glob('*.so*')]:
        print(file.name, [l.strip() for l in subprocess.check_output(['readelf','-W','-d','-l',str(file)],text=True).splitlines() if 'NEEDED' in l or 'Requesting' in l])
    audit(destination, architecture)
