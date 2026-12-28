"""Package trusted hosted-runner binaries only. No image pull, app code, or site packages."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import sysconfig
import tempfile

def require(ok):
    if not ok:
        raise SystemExit('Review requires the locked hosted Linux environment')

def build():
    e = os.environ
    require(sys.platform == 'linux' and e.get('RUNNER_ENVIRONMENT') == 'github-hosted'
            and e.get('GITHUB_ACTIONS') == 'true' and e.get('RUNNER_ARCH') == 'X64')
    require(shutil.which('node') and sys.version_info >= (3, 10))
    node = Path(shutil.which('node')).resolve()
    require(node.is_relative_to(Path(e['RUNNER_TOOL_CACHE']) / 'node'))
    py = Path(sys.executable).resolve()
    std = Path(sysconfig.get_path('stdlib')).resolve()
    require(py.parent == Path('/usr/bin') and re.fullmatch(r'/usr/lib/python3\.\d+', str(std)))
    env = {'PATH': '/usr/bin:/bin', 'LANG': 'C', 'HOME': '/nonexistent'}
    def output(*argv):
        return subprocess.check_output(argv, cwd='/', env=env, stderr=subprocess.DEVNULL, text=True).strip()
    require(output(node, '-p', 'process.versions.node.split(".")[0]') in {'22','24'})
    require(output('/usr/bin/docker', 'info', '--format', '{{.OSType}}') == 'linux')
    files = {}
    def add(original, dest, elf=False):
        files[str(dest).lstrip('/')] = Path(original)
        if elf:
            deps = output('/usr/bin/ldd', original)
            require('not found' not in deps)
            for name in re.findall(r'(?:^|\s)(/[^ \n\t]+)\s+\(', deps):
                require(name.startswith(('/lib/', '/lib64/', '/usr/lib/')))
                files[name.lstrip('/')] = Path(name)
    add(py, 'usr/bin/python3', True)
    add(node, 'usr/local/bin/node', True)
    for p in sorted(std.rglob('*')):
        if p.is_symlink() or not p.is_file() or not p.resolve().is_relative_to(std):
            continue
        if set(p.parts).intersection({'__pycache__', 'site-packages', 'dist-packages', 'test', 'tests'}):
            continue
        # The catalogues need the standard library, not UI/device extensions.
        if p.suffix == '.so' and p.name.split('.')[0] not in {
            '_hashlib','_sha1','_sha2','_sha256','_sha512','_sha3','_blake2','_md5',
            '_json','_bisect','_decimal','_struct','_random','_opcode','_csv',
            '_datetime','_typing','_contextvars','_heapq','_pickle','_bz2','_lzma',
            'unicodedata','math','array','binascii','zlib','_posixsubprocess','select','fcntl'
        }:
            continue
        if p.suffix in {'.py', '.so'}:
            add(p, p, p.suffix == '.so')
    with tempfile.TemporaryDirectory(dir=e['RUNNER_TEMP']) as d:
        root = Path(d) / 'runtime'
        root.mkdir(mode=0o755)
        for rel, source in files.items():
            target = root / rel
            target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(source, target)
            target.chmod(0o555)
        # Force readable directories for the unprivileged UID in the image.
        for p in [root, *root.rglob('*')]:
            if p.is_dir():
                p.chmod(0o755)
        archive = Path(d) / 'runtime.tar'
        output('/usr/bin/tar','--sort=name','--mtime=@0','--owner=0','--group=0','--numeric-owner',
               '-cf',archive,'-C',root,'.')
        checksum = hashlib.sha256()
        with archive.open('rb') as f:
            for block in iter(lambda: f.read(1024 * 1024), b''):
                checksum.update(block)
        digest = checksum.hexdigest()
        image = output('/usr/bin/docker','image','import','--platform=linux/amd64',archive)
        require(re.fullmatch(r'sha256:[0-9a-f]{64}', image))
        print(json.dumps({'image':image,'runtimeTar':digest,'node':output(node,'-v'),'python':sys.version.split()[0]}))
if __name__ == '__main__':
    build()
