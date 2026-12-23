"""Build-time only. Verify pinned portable code before extracting regular files."""
import hashlib
import io
import os
import tempfile
import tarfile
import urllib.request
from pathlib import Path, PurePosixPath

SOURCES = (
    ('qjs', 'quickjs-ng/quickjs', 'v0.18.0', '28bcd89aa3683fd2a946537e5ce3f11cc46b5cbf3383c7561aaef3df5ff9f1dd'),
    ('miniz', 'richgel999/miniz', '3.1.2', '98468f8924934b723276680f85238b6c78bf1f8b49b4459cc9b7214a20e2e9fb'),
)


def fetch(folder):
    for key, repo, version, sha in SOURCES:
        url = 'https://codeload.github.com/'+repo+'/tar.gz/refs/tags/'+version
        target = folder/key
        target.mkdir(exist_ok=True, parents=True)
        cache_dir = os.environ.get('LETTER_VENDOR_CACHE')
        cached = Path(cache_dir)/f'{key}-{sha}.tar.gz' if cache_dir else None
        data = cached.read_bytes() if cached and cached.is_file() else None
        if data is None or hashlib.sha256(data).hexdigest() != sha:
            for i in range(3):
                try:
                    with urllib.request.urlopen(url, timeout=40) as response:
                        data = response.read(9000000)
                    break
                except OSError:
                    if i == 2:
                        raise
            if hashlib.sha256(data).hexdigest() != sha:
                raise ValueError('Unexpected source digest for '+repo)
            if cached:
                cached.parent.mkdir(parents=True, exist_ok=True)
                with tempfile.NamedTemporaryFile(dir=cached.parent, delete=False) as tmp:
                    tmp.write(data)
                    temp_path = Path(tmp.name)
                try:
                    os.replace(temp_path, cached)
                finally:
                    temp_path.unlink(missing_ok=True)
        with tarfile.open(fileobj=io.BytesIO(data)) as tf:
            for entry in tf:
                p = PurePosixPath(entry.name)
                if not entry.isfile() or len(p.parts)!=2 or p.is_absolute() or '..' in p.parts:
                    continue
                if p.suffix not in ('.c','.h') and p.name != 'LICENSE':
                    continue
                if '\\' in p.name or ':' in p.name:
                    raise ValueError('Invalid archive member')
                (target/p.name).write_bytes(tf.extractfile(entry).read())
        print(repo, version, sha)
    (folder/'miniz/miniz_export.h').write_text('#define MINIZ_EXPORT\n', encoding='utf-8')


if __name__ == '__main__':
    fetch(Path('dist/windows-native'))
