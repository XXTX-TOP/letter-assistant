#!/usr/bin/env python3
"""Build the standalone DTK6 editor in a fresh directory. Never run or install it."""
import argparse
import json
import os
from pathlib import Path
import platform
import re
import runpy
import shlex
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
# The PDF helper has a different source, ABI policy and output. Share only its
# side-effect-free command probe, never its chooser build or installation paths.
run = runpy.run_path(str(HERE.parent / 'build-helper.py'))['run']
MODULES = ('dtk6widget', 'dtk6gui', 'dtk6core', 'Qt6Widgets', 'Qt6Gui', 'Qt6Core')
MACHINES = {'x86_64': 'Advanced Micro Devices X86-64', 'aarch64': 'AArch64'}
NAME = 'letter-dtk-editor'
# Increase before distributing a different preview for the same source version.
PREVIEW_REVISION = 2
CXX = '/usr/bin/g++'
LIBROOT = Path('/usr/lib')
SCRATCH = (Path('/tmp'), Path('/var/tmp'))


def require(ok, message):
    if not ok:
        raise ValueError(message)


def preview_version():
    source = HERE.parents[3] / '.codex-plugin/plugin.json'
    base = json.loads(source.read_text(encoding='utf-8')).get('version')
    require(isinstance(base, str) and re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', base),
            'invalid source version')
    require(type(PREVIEW_REVISION) is int and 1 <= PREVIEW_REVISION <= 999999,
            'invalid DTK preview revision')
    return f'{base}~dtk.preview.{PREVIEW_REVISION}'


def destination(output):
    path = Path(output).absolute()
    require('..' not in path.parts and path.parent.is_dir() and path.parent.resolve() == path.parent,
            'use an existing real parent directory without symlinks')
    require(not path.exists() and not path.is_symlink(), 'output must be a new directory')
    # Restrict writes to scratch space or a user workspace, never system prefixes.
    roots = list(SCRATCH)
    home = Path.home().resolve()
    if Path('/home') in home.parents or home == Path('/root'):
        roots.append(home)
    require(any(base in path.parents for base in roots), 'use a scratch path under /tmp, /var/tmp or home')
    require(not {'.local', '.config', 'bin', 'libexec', '.git'}.intersection(path.parts)
            and HERE.parents[3] not in path.parents, 'installation and source paths are reserved')
    return path


def checked_flags(raw, link):
    flags = shlex.split(raw)
    for arg in flags:
        if arg == '-pthread':
            continue
        if arg.startswith('-L' if link else '-I'):
            path = Path(arg[2:])
            allowed = [Path('/usr/lib')] if link else [Path('/usr/include'), Path('/usr/lib')]
            require(path.is_absolute() and not re.search(r'/(?:qt5|dtk5)(?:/|$)', arg, re.I)
                    and any(path.resolve().is_relative_to(p) for p in allowed),
                    'non-system SDK directory: ' + arg)
        elif link:
            require(re.fullmatch(r'-l[\w.+-]+', arg) and
                    not re.match(r'-l(?:Qt(?!6)|dtk(?!6))', arg, re.I), 'unexpected library: ' + arg)
        else:
            require(arg == '-fPIC' or re.fullmatch(r'-D\w+(?:=[\w.+-]+)?', arg),
                    'unexpected compiler option: ' + arg)
    if link:
        require(all('-l' + m in flags for m in MODULES), 'incomplete DTK6/Qt6 link flags')
    return flags


def sdk(machine):
    triplet = machine + '-linux-gnu'
    env = dict(PATH='/usr/bin:/bin', LANG='C', LC_ALL='C',
               PKG_CONFIG_LIBDIR=f'/usr/lib/{triplet}/pkgconfig:/usr/lib/pkgconfig:/usr/share/pkgconfig')
    require(run([CXX, '-dumpmachine'], env) == triplet, 'native compiler required')

    def pkg(option, *modules):
        return run(['/usr/bin/pkg-config', option, *modules], env)

    versions = {m: pkg('--modversion', m) for m in MODULES}
    require(versions['dtk6widget'] in ('6.7.52', '6.7.52.0') and
            all(re.fullmatch(r'6\.\d+\.\d+(?:\.\d+)?', versions[m]) for m in MODULES[:3]) and
            all(versions[m] == '6.8.0' for m in MODULES[3:]), f'unexpected SDK: {versions}')
    return (env, versions, checked_flags(pkg('--cflags', *MODULES), False),
            checked_flags(pkg('--libs', *MODULES), True))


def inspect_elf(file, machine, env, soname=None):
    # Inspect metadata only. Do not use ldd, dlopen or a GUI probe.
    info = run(['/usr/bin/readelf', '-W', '-h', '-d', str(file)], env)
    require(re.search(r'Class:\s+ELF64\s*$', info, re.M) and
            re.search(r'Machine:\s+' + re.escape(MACHINES[machine]) + r'\s*$', info, re.M),
            'wrong ELF architecture: ' + file.name)
    require(not re.search(r'\((?:RUNPATH|RPATH)\)', info), 'embedded library search path')
    needed = set(re.findall(r'\(NEEDED\).*?\[([^\]]+)\]', info))
    require(needed and all('/' not in name for name in needed), 'invalid dynamic dependencies')
    toolkit = {n for n in needed if n.lower().startswith(('libqt', 'libdtk'))}
    # Dtk6Log uses its own SONAME major 0, independent of the UI ABI.
    require(all(n == 'libdtk6log.so.0' or re.fullmatch(r'lib(?:Qt6|dtk6(?!log))\w+\.so\.6', n)
                for n in toolkit),
            'mixed or unexpected toolkit ABI: ' + file.name)
    if soname:
        require(re.findall(r'\(SONAME\).*?\[([^\]]+)\]', info) == [soname],
                'unexpected SONAME: ' + file.name)
    else:
        require({'libdtk6widget.so.6', 'libQt6Widgets.so.6'} <= toolkit, 'missing widget linkage')
    return toolkit


def audit(binary, machine, env):
    pending = inspect_elf(binary, machine, env)
    seen = set()
    while pending:
        name = pending.pop()
        seen.add(name)
        library = (LIBROOT / (machine + '-linux-gnu') / name).resolve(strict=True)
        require(library.is_relative_to(LIBROOT), 'non-system toolkit library')
        if name.startswith('libQt6'):
            require(library.name == name + '.8.0', 'wrong Qt runtime version: ' + name)
        elif name == 'libdtk6widget.so.6':
            require(library.name in (name + '.7.52', name + '.7.52.0'), 'wrong DTK widget version')
        pending.update(inspect_elf(library, machine, env, name) - seen)


def build(output):
    machine = platform.machine()
    require(sys.platform == 'linux' and machine in MACHINES, 'native Linux x86_64 or aarch64 required')
    out = destination(output)
    src = HERE / 'main.cpp'
    require(src.is_file() and not src.is_symlink(), 'missing regular editor/main.cpp')
    env, versions, cflags, libs = sdk(machine)
    out.mkdir(mode=0o700)
    try:
        with tempfile.TemporaryDirectory(dir=out) as scratch:
            work = Path(scratch)
            env['TMPDIR'] = str(work)
            header, obj, exe = work/'sdk.h', work/'main.o', work/NAME
            header.write_text(
                f'#define LETTER_DTK_VERSION "{preview_version()}"\n'
                '#include <DApplication>\n#include <QtGlobal>\n'
                'static_assert((DTK_VERSION >> 24) == 6, "DTK6 headers required");\n'
                'static_assert(QT_VERSION == QT_VERSION_CHECK(6,8,0), "Qt 6.8.0 headers required");\n',
                encoding='ascii')
            run([CXX, '-std=c++17', '-fPIC', '-Wall', '-Wextra', '-DLETTER_DTK_ABI=6',
                 *cflags, '-include', str(header), '-c', str(src), '-o', str(obj)], env)
            run([CXX, str(obj), *libs, '-o', str(exe)], env)
            audit(exe, machine, env)
            require(exe.is_file() and not exe.is_symlink() and os.access(exe, os.X_OK),
                    'linker did not produce a regular executable')
            os.link(exe, out/NAME)  # Same filesystem, atomic and no overwrite.
    except BaseException:
        try:
            out.rmdir()  # Never delete files placed here by someone else.
        except OSError:
            pass
        raise
    return machine, versions, out/NAME


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--version', action='version', version=preview_version())
    parser.add_argument('output', help='new output directory outside the repository')
    try:
        print(*build(parser.parse_args().output))
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        sys.exit(f'DTK6 editor build stopped: {exc}')
