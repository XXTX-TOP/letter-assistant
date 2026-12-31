#!/usr/bin/env python3
"""Reuse only pinned, unmodified registry image bytes; verify all content before import."""
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile
from time import monotonic

HERE = Path(__file__).resolve().parent
MANIFEST_TYPES = {'application/vnd.docker.distribution.manifest.v2+json',
                  'application/vnd.oci.image.manifest.v1+json'}


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def sha(file):
    with file.open('rb') as src:
        hash_ = sha256()
        for block in iter(lambda: src.read(1024 * 1024), b''):
            hash_.update(block)
    return hash_.hexdigest()


def checked_file(path, expected, size=None):
    require(path.is_file() and not path.is_symlink(), 'Missing or unsafe image input: ' + path.name)
    require(size is None or path.stat().st_size == size, 'Wrong image input size: ' + path.name)
    require(sha(path) == expected, 'Image SHA-256 mismatch: ' + path.name)
    return path


def verify(cache, expected, arch):
    require(cache.is_dir() and not cache.is_symlink(), 'Unsafe image cache directory')
    require(re.fullmatch('[0-9a-f]{64}', expected) is not None, 'Invalid pinned image digest')
    manifest = json.loads(checked_file(cache/'manifest.json', expected).read_text())
    require(manifest.get('schemaVersion') == 2 and manifest.get('mediaType') in MANIFEST_TYPES, 'Expected a pinned single-platform image manifest')
    def blob(item):
        match = re.fullmatch('sha256:([0-9a-f]{64})', item['digest'])
        require(match is not None and isinstance(item['size'], int) and item['size'] > 0, 'Invalid layer descriptor')
        return checked_file(cache/match[1], match[1], item['size'])
    config = blob(manifest['config'])
    metadata = json.loads(config.read_text())
    require(metadata.get('os') == 'linux' and metadata.get('architecture') == arch, 'Cached image platform mismatch')
    layers = [blob(row) for row in manifest['layers']]
    require(len(layers) == len(metadata['rootfs']['diff_ids']) and bool(layers), 'Incomplete rootfs image')
    # The dir transport includes a fixed version marker; never consume extra
    # entries (especially a rootfs, test profile, credential or signature).
    allowed = {'manifest.json', 'version', config.name} | {p.name for p in layers}
    require({p.name for p in cache.iterdir()} <= allowed, 'Unexpected registry cache entry')
    version = cache/'version'
    require(version.is_file() and not version.is_symlink() and version.read_bytes().strip() == b'Directory Transport Version: 1.1', 'Wrong dir transport version')
    return 'sha256:' + config.name


def stream_archive(cache, expected, image, arch, out):
    """Docker save-compatible OCI/legacy manifest envelope around original blobs.

    Source bytes are independently verified by prepare() before this function.
    Layer ordering follows the pinned registry manifest, never a directory scan.
    """
    manifest_path = cache/'manifest.json'
    manifest = json.loads(manifest_path.read_text())
    config = manifest['config']['digest'].split(':')[1]
    layers = [row['digest'].split(':')[1] for row in manifest['layers']]
    blob_path = lambda digest: 'blobs/sha256/'+digest
    index = {
        'schemaVersion': 2, 'mediaType': 'application/vnd.oci.image.index.v1+json',
        'manifests': [{
            'mediaType': manifest['mediaType'], 'digest': 'sha256:'+expected,
            'size': manifest_path.stat().st_size,
            'platform': {'os':'linux', 'architecture':arch},
            'annotations': {
                'io.containerd.image.name': 'docker.io/library/'+image,
                'org.opencontainers.image.ref.name': image.split(':')[1]
            }
        }]
    }
    legacy = [{'Config':blob_path(config), 'RepoTags':[image], 'Layers':[blob_path(layer) for layer in layers]}]
    layout = {'imageLayoutVersion':'1.0.0'}
    with tarfile.open(fileobj=out, mode='w|', bufsize=1024*1024) as tar:
        def add_bytes(name, obj):
            data = json.dumps(obj, separators=(',',':')).encode()
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, BytesIO(data))
        def add_file(name, file):
            info = tarfile.TarInfo(name)
            info.size = file.stat().st_size
            with file.open('rb') as src:
                tar.addfile(info, src)
        add_bytes('oci-layout', layout)
        add_bytes('index.json', index)
        add_bytes('manifest.json', legacy)
        add_file(blob_path(expected), manifest_path)
        for digest in sorted({config, *layers}):
            add_file(blob_path(digest), cache/digest)


def run(*args):
    subprocess.run(args, check=True, stdout=sys.stderr)


def prepare(suite, arch, cache):
    require(os.getenv('RUNNER_ENVIRONMENT') == 'github-hosted' and os.getenv('GITHUB_ACTIONS') == 'true' and os.getuid() != 0, 'GitHub-hosted runner required')
    row = json.loads((HERE/'sources.json').read_text())['images'][suite]
    digest = row[arch]
    require(re.fullmatch('[0-9a-f]{64}', digest) is not None, 'Invalid pinned digest')
    start = monotonic()
    if cache.exists() or cache.is_symlink():
        config = verify(cache, digest, arch)
        source = 'verified hit'
    else:
        require(os.getenv('LETTER_LINUX_CACHE_REQUIRED') != '1', 'Required registry image cache miss')
        cache.mkdir(parents=True)
        # Ubuntu 22.04's signed skopeo lacks --preserve-digests. The dir
        # transport retains the original compression; verify() rejects any
        # manifest conversion before the image can be loaded or cached.
        run('skopeo', '--override-os', 'linux', '--override-arch', arch,
            'copy', 'docker://'+row['base']+'@sha256:'+digest, 'dir:'+str(cache))
        config = verify(cache, digest, arch)
        source = 'verified download'
    verified = monotonic()
    print(f'Rootfs archive cache: {source}; verified {verified-start:.2f}s', file=sys.stderr)
    image = 'letter-rootfs-verified:' + digest
    # Stream original verified compressed blobs into the Docker loader, whose
    # layer import handles decompression; no second uncompressed image tar.
    try:
        with subprocess.Popen(['docker', 'load'], stdin=subprocess.PIPE, stdout=sys.stderr) as proc:
            try:
                stream_archive(cache, digest, image, arch, proc.stdin)
            finally:
                proc.stdin.close()
            if proc.wait() != 0:
                raise subprocess.CalledProcessError(proc.returncode, proc.args)
        print('Rootfs loader: direct compressed stream', file=sys.stderr)
    except (subprocess.CalledProcessError, BrokenPipeError, OSError) as error:
        require(os.getenv('LETTER_ROOTFS_STREAM_REQUIRED') != '1', 'Required direct stream rejected: '+str(error))
        # Portable fallback: same verified bytes, temporary docker-archive
        # outside the cache. Never weaken the SHA or identity checks.
        print('Rootfs loader: verified archive fallback: '+str(error), file=sys.stderr)
        require(verify(cache, digest, arch) == config, 'Image changed before fallback')
        with tempfile.TemporaryDirectory(dir=cache.parent) as tmp:
            archive = Path(tmp)/'image.tar'
            run('skopeo', 'copy', 'dir:'+str(cache), 'docker-archive:'+str(archive)+':'+image)
            run('docker', 'load', '-i', str(archive))
    result = subprocess.check_output(['docker','image','inspect','--format','{{.Id}} {{.Architecture}}', image], text=True).strip()
    require(result == config+' '+arch, 'Daemon image identity or architecture mismatch')
    print(f'Rootfs import: {monotonic()-verified:.2f}s; config {config}', file=sys.stderr)
    print(image)


if __name__ == '__main__':
    if sys.argv[1] == 'verify':
        print(verify(Path(sys.argv[2]), sys.argv[3], sys.argv[4]))
    else:
        prepare(sys.argv[1], sys.argv[2], Path(sys.argv[3]))
