#!/usr/bin/env python3
"""Pack an already compiled Deepin 25 DTK6 editor, without running or installing it."""
import argparse
import configparser
import io
import json
import os
from pathlib import Path
import platform
import re
import runpy
import stat
import subprocess
import sys
import tarfile
import tempfile
import xml.etree.ElementTree as ET

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
BUILD = runpy.run_path(str(HERE / 'build-editor.py'))
NAME, require = BUILD['NAME'], BUILD['require']
PACKAGE = NAME + '-preview'
APP = 'io.github.XXTX_TOP.LetterDraft'
MIMES = {'.xml': ('application/x-letter-assistant-draft', '*.ladraft'),
         '.letter.xml': ('application/x-letter-assistant-letter', '*.laletter')}
TARGETS = {'x86_64': ('amd64', '/lib64/ld-linux-x86-64.so.2'),
           'aarch64': ('arm64', '/lib/ld-linux-aarch64.so.1')}
# QPA backends are loaded dynamically, outside the executable's DT_NEEDED list.
EXTRA = ('qt6-qpa-plugins', 'libxcb-cursor0', 'qt6-wayland',
         'shared-mime-info', 'desktop-file-utils')


def command(work, *args):
    return subprocess.check_output(['/usr/bin/' + args[0], *args[1:]], cwd=work,
                                   env=dict(PATH='/usr/bin:/bin', LC_ALL='C', HOME=str(work),
                                            TMPDIR=str(work), XDG_DATA_DIRS=str(work/'share')))


def snapshot(source):
    path = Path(source).absolute()
    require(path.name == NAME and path.resolve(strict=True) == path and path.is_file(),
            'expected a regular compiled letter-dtk-editor without symlinks')
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as stream:
        info = os.fstat(stream.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_mode & 0o111 and not info.st_mode & 0o6000
                and 0 < info.st_size <= 64*1024*1024, 'invalid editor file, mode or size')
        data = stream.read(info.st_size + 1)
        require(len(data) == info.st_size, 'editor changed while reading')
        return data


def write(path, data, mode=0o644):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('xb') as stream:
        stream.write(data)
    path.chmod(mode)


def dependencies(work, binary, machine):
    arch, loader = TARGETS[machine]
    require(command(work, 'dpkg', '--print-architecture').decode().strip() == arch,
            'kernel and dpkg architectures disagree')
    BUILD['audit'](binary, machine, dict(PATH='/usr/bin:/bin', LC_ALL='C'))
    headers = command(work, 'readelf', '-W', '-l', str(binary)).decode()
    require(re.findall(r'Requesting program interpreter: ([^\]]+)\]', headers) == [loader],
            'unexpected executable interpreter')
    # shlibdeps needs a source control file. Use only this private staging tree.
    write(work/'debian/control', (f'Source: {PACKAGE}\nSection: editors\nPriority: optional\n'
          f'Maintainer: Letter Assistant <xxtxtop@gmail.com>\n\nPackage: {PACKAGE}\n'
          'Architecture: any\nDescription: Native letter editor preview\n').encode())
    line = command(work, 'dpkg-shlibdeps', '-O', '-e' + str(binary)).decode().strip()
    key, _, value = line.partition('=')
    require(key == 'shlibs:Depends' and value and '\n' not in value and '\r' not in value,
            'missing or ambiguous shlibdeps output')
    packages = re.findall(r'(?:^|[,|])\s*([a-z0-9][a-z0-9+.\-]*)', value)
    require(all(any(name.startswith(lib) for name in packages)
                for lib in ('libdtk6widget', 'libqt6widgets', 'libc6', 'libstdc++6'))
            and not any(name.endswith('-dev') for name in packages), 'incomplete runtime dependency map')
    return ', '.join([value, *(name for name in EXTRA if name not in packages)])


def launcher(folder):
    # Validate each group before binding all three executable paths to /usr/bin.
    cfg = configparser.ConfigParser(interpolation=None, delimiters=('=',))
    cfg.optionxform = str
    cfg.read_string((folder/(APP+'.desktop')).read_text(encoding='utf-8'))
    require(cfg.sections() == ['Desktop Entry', 'Desktop Action NewLetter'] and not cfg.defaults(),
            'unexpected desktop groups')
    entry, action = cfg['Desktop Entry'], cfg['Desktop Action NewLetter']
    require(entry.get('Type') == 'Application' and entry.get('Terminal') == 'false'
            and entry.get('Actions') == 'NewLetter;' and entry.get('DBusActivatable', 'false') == 'false'
            and entry.get('MimeType') == ''.join(mime+';' for mime, _ in MIMES.values())
            and entry.get('Name[zh_CN]') and entry.get('Comment[zh_CN]')
            and action.get('Name[zh_CN]') == '新建工作联系函', 'unexpected desktop associations')
    for group, key, args in ((entry, 'TryExec', ''), (entry, 'Exec', ' %f'), (action, 'Exec', ' --letter')):
        require(group.get(key) == NAME+args, 'changed desktop launch contract')
        group[key] = '/usr/bin/'+NAME+args
    output = io.StringIO()
    cfg.write(output, space_around_delimiters=False)
    return output.getvalue().encode()


def mime_xml(folder, suffix):
    data = (folder/(APP+suffix)).read_bytes()
    mime, glob = MIMES[suffix]
    ns = '{http://www.freedesktop.org/standards/shared-mime-info}'
    doc = ET.fromstring(data)
    require(doc.tag == ns+'mime-info' and len(doc) == 1 and doc[0].tag == ns+'mime-type'
            and doc[0].attrib == {'type': mime}, 'unexpected MIME registration')
    rules = [(ns+'glob', {'pattern': glob, 'case-sensitive': 'true'})]
    if suffix == '.xml':
        rules.insert(0, (ns+'sub-class-of', {'type': 'application/json'}))
    require(all(len(node) == 0 for node in doc[0])
            and [(n.tag, n.attrib) for n in doc[0] if n.tag != ns+'comment'] == rules,
            'unexpected MIME rules')
    return data


def payload(editor):
    folder = HERE/'integration'
    files = {'usr/bin/'+NAME: (editor, 0o755),
             'usr/share/applications/'+APP+'.desktop': (launcher(folder), 0o644),
             'usr/share/doc/'+PACKAGE+'/copyright': ((ROOT/'LICENSE').read_bytes(), 0o644)}
    for suffix in MIMES:
        files['usr/share/mime/packages/'+APP+suffix] = (mime_xml(folder, suffix), 0o644)
    return files


def verify(archive, expected):
    # Check the exact files dpkg will see, including the absence of maintainer scripts.
    dirs = {str(parent) for name in expected for parent in Path(name).parents}
    seen = set()
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:') as tar:
        for item in tar:
            name = item.name.removeprefix('./').rstrip('/') or '.'
            require(item.uid == item.gid == 0 and name not in seen, 'unexpected owner or duplicate')
            seen.add(name)
            if item.isdir():
                require(name in dirs and item.mode == 0o755, 'unexpected package directory')
            else:
                require(item.isfile() and name in expected, 'unexpected member: ' + name)
                data, mode = expected[name]
                require(item.mode == mode and item.size == len(data) and tar.extractfile(item).read() == data,
                        'changed contents or mode: ' + name)
    require(expected.keys() <= seen, 'incomplete archive')


def assemble(work, machine, editor):
    arch = TARGETS[machine][0]
    base = json.loads((ROOT/'.codex-plugin/plugin.json').read_text(encoding='utf-8'))['version']
    require(re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', base), 'invalid source version')
    version = base + '~dtk.preview.1'
    tree = work/'package'
    files = payload(editor)
    for name, (data, mode) in files.items():
        write(tree/name, data, mode)
    command(work, 'desktop-file-validate', str(tree/'usr/share/applications'/(APP+'.desktop')))
    deps = dependencies(work, tree/'usr/bin'/NAME, machine)
    control = f"""Package: {PACKAGE}
Version: {version}
Architecture: {arch}
Section: editors
Priority: optional
Maintainer: Letter Assistant <xxtxtop@gmail.com>
Installed-Size: {sum((len(data)+1023)//1024 for data, _ in files.values())}
Depends: {deps}
Recommends: fonts-noto-cjk
Description: Native offline letter editor for Deepin 25 (noncommercial preview)
 Independent DTK6 preview with local draft editing.
""".encode()
    write(tree/'DEBIAN/control', control)
    # Hosted checks use umask 077. Package directories must still be traversable.
    for path in [tree, *tree.rglob('*')]:
        if path.is_dir():
            path.chmod(0o755)
    deb = work/f'{PACKAGE}_{version}_{arch}.deb'
    command(work, 'dpkg-deb', '--root-owner-group', '-Zxz', '-z3', '--build', str(tree), str(deb))
    verify(command(work, 'dpkg-deb', '--ctrl-tarfile', str(deb)), {'control': (control, 0o644)})
    verify(command(work, 'dpkg-deb', '--fsys-tarfile', str(deb)), files)
    deb.chmod(0o644)
    return deb, deps


def package(source, output):
    machine = platform.machine()
    require(sys.platform == 'linux' and machine in TARGETS, 'native Linux x86_64 or aarch64 required')
    out = BUILD['destination'](output)
    editor = snapshot(source)
    out.mkdir(mode=0o700)
    try:
        with tempfile.TemporaryDirectory(dir=out) as tmp:
            deb, deps = assemble(Path(tmp), machine, editor)
            target = out/deb.name
            os.link(deb, target)  # Refuse even a late collision.
    except BaseException:
        try:
            out.rmdir()
        except OSError:
            pass
        raise
    return target, deps


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('compiled_editor')
    parser.add_argument('output')
    args = parser.parse_args()
    try:
        path, depends = package(args.compiled_editor, args.output)
        print(path)
        print('Depends:', depends)
    except (OSError, ValueError, KeyError, configparser.Error, ET.ParseError, tarfile.TarError, subprocess.CalledProcessError) as exc:
        sys.exit(f'DTK6 preview packaging stopped: {exc}')
