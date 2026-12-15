"""Read-only pre/post checks for the verified Word release and a dedicated Pages checkout."""
import hashlib
import os
from pathlib import Path
import stat
import subprocess
import sys

SITE = {'index.html', 'editor/index.html', 'LICENSE.txt'}
MARKER = {'.nojekyll': hashlib.sha1(b'blob 0\0').hexdigest()}
# Paths, not asset contents. Review any path migration before allowing rsync to delete files.
ICONS = 'align bold color edit face fonts import indent inspect layout red selection size spacing style templates underline'
WORD = {'word/'+name for name in (
    'Fluent-LICENSE.txt LICENSE.txt collector.js commands.html commands.js editing.js engine.js '
    'fflate-LICENSE.txt inspect.js manifest.xml rules.js taskpane.css taskpane.html taskpane.js '
    'version.json icons/app32.png icons/app64.png').split()}
WORD |= {f'word/icons/{name}{size}.png' for name in ICONS.split() for size in (16, 32, 80)}
LEGACY = WORD | MARKER.keys()


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def validate(files, *, source=False):
    keys = files.keys()
    require(keys == LEGACY or (not source and keys == LEGACY | SITE), 'unexpected or incomplete site')
    require({p for p, h in files.items() if h == MARKER['.nojekyll']} == MARKER.keys(),
            'invalid marker or empty asset')
    return files


def tracked(raw, index=False):
    require(raw.endswith(b'\0'), 'missing Git records')
    result, directories = {}, set()
    for row in raw[:-1].split(b'\0'):
        meta, path = row.split(b'\t', 1)
        mode, kind, oid = meta.split()
        if index:
            kind, oid = oid, kind
        name = path.decode('ascii')
        if not index and (mode, kind) == (b'040000', b'tree'):
            require(name not in directories, 'duplicate directory')
            directories.add(name)
            continue
        require(mode == b'100644' and kind == (b'0' if index else b'blob') and name not in result,
                'non-regular file, duplicate or unmerged path')
        result[name] = oid.decode('ascii')
    if not index:
        require(directories == {os.path.dirname(p) for p in result if '/' in p}, 'unexpected Git trees')
    return validate(result)


def disk(root, expected, *, checkout=False):
    # Inspect every directory, including ignored/untracked entries. Never follow symlinks.
    require(stat.S_ISDIR(root.lstat().st_mode), 'site root must be a directory')
    if checkout:
        require(stat.S_ISDIR((root/'.git').lstat().st_mode), 'expected independent checkout')
    dirs = {Path('.')} | {Path(p).parent for p in expected}
    allowed = dirs | set(map(Path, expected))
    for folder in sorted(dirs, key=lambda d: len(d.parts)):
        location = root/folder
        require(stat.S_ISDIR(location.lstat().st_mode), 'unsafe directory')
        names = set(os.listdir(location))
        if checkout and not folder.parts:
            names.remove('.git')
        require(names == {p.name for p in allowed if p.parts and p.parent == folder}, 'unexpected disk paths')
    result = {}
    for name in expected:
        file = root/name
        info = file.lstat()
        require(stat.S_ISREG(info.st_mode) and not info.st_mode & 0o111 and info.st_nlink == 1,
                'unsafe asset')
        digest = hashlib.sha1(f'blob {info.st_size}\0'.encode())
        with file.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1048576), b''):
                digest.update(chunk)
        result[name] = digest.hexdigest()
    return validate(result, source=not checkout)


def verify(head, index, working, source, prior=None):
    validate(head)
    validate(source, source=True)
    target = head | {path: source[path] for path in WORD}
    expected = head if prior is None else target
    require(index == working == expected, 'unexpected index, worktree, or non-Word change')
    plan = hashlib.sha256(repr([sorted(head.items()), sorted(target.items())]).encode()).hexdigest()
    require(prior is None or prior == plan, 'checkout or release changed during sync')
    return plan


def main(args):
    require(len(args) in (2, 3) and args[1] == ('before' if len(args) == 2 else 'staged'), 'invalid phase')
    def git(*params):
        return subprocess.check_output(['git', '--no-optional-locks', *params],
                                       env={**os.environ, 'GIT_NO_LAZY_FETCH': '1', 'GIT_ALLOW_PROTOCOL': 'file'})
    require(stat.S_ISDIR(Path('.git').lstat().st_mode), 'invalid checkout')
    head = tracked(git('ls-tree', '-rtz', 'HEAD'))
    index = tracked(git('ls-files', '-sz'), index=True)
    working = disk(Path.cwd(), index, checkout=True)
    source = disk(Path(args[0]), LEGACY)
    plan = verify(head, index, working, source, *args[2:])
    if len(args) == 2:
        print(plan)


if __name__ == '__main__':
    main(sys.argv[1:])
