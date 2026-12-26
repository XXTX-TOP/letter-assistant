"""Fresh, offline GitHub-hosted Deepin runtime only. No real profile or GUI."""
import argparse
import ctypes as c
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess as sp
import sys
import tempfile

NAME = 'letter-dtk-editor-preview'
LEGACY = 'letter-assistant-preview'
APP = 'io.github.XXTX_TOP.LetterDraft.desktop'
BIN = Path('/usr/bin/letter-dtk-editor')
TYPES = {'.ladraft': 'application/x-letter-assistant-draft',
         '.laletter': 'application/x-letter-assistant-letter'}
OLD = {
    'amd64': {'c9967db7': 'e7bbc11e3edea56bae5eee1cc94dde2a47bc6e5086ac37edcc097b9c2f508e43',
              '21a383a1': 'f98f2f0d2006fa28ece4a2e4c39d14df714da005724003535dd5c67c035a52d8'},
    'arm64': {'c9967db7': '7ec7c909ae9fddd45f9fdc61235ce0f0c160643fc316d634aae16cf23e8f27c3',
              '21a383a1': '9f1ca529010f627fb8147f2deb0262d4dee745ef3d6e256e666d484fddca903d'}
}
LEGACY_VERSION = '1.6.16+preview.1797933988.c8d7cf77e'
LEGACY_SHA = {
    'amd64': 'dfe7d51477c2bb590636c0471aca7db02b83269d69cbd4cfc153fdb603d76738',
    'arm64': '4214e1c9a2760f464f91cbfc84e6310414e73d247e78943d33c32a65d02ca29c',
}
ALT = 'test-existing-choice.desktop'


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def run(*cmd):
    return sp.check_output(cmd, text=True, timeout=75).strip()


def digest(path):
    with path.open('rb') as stream:
        h = hashlib.sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
        return h.hexdigest()


def fixtures(home, preference):
    doc = dict(format='letter-assistant.dtk.text', version=1, title='合成稿', body='正文\n第二段')
    fields = dict(subject='合成函', to='测试乙组', org='测试甲组', branch='', agent='', receiver='',
                  level='普通', stem='LH', seq='007', date='2024-02-29', body=doc['body'], closing='', attachment='')
    data = {'.ladraft': doc, '.laletter': dict(format='letter-assistant.dtk.letter', version=1, fields=fields),
            '.草稿.json': dict(format='letter-assistant/v1', **fields)}
    for ext, obj in data.items():
        (home / ('合成 # 50%'+ext)).write_text(json.dumps(obj, ensure_ascii=False), encoding='utf8')
    if preference:
        apps = home/'data/applications'
        apps.mkdir(parents=True)
        (apps/ALT).write_text('[Desktop Entry]\nType=Application\nName=Test only\nExec=/usr/bin/false %f\n'
                              'MimeType='+';'.join(TYPES.values())+';\n', encoding='utf8')
        (home/'config').mkdir()
        (home/'config/mimeapps.list').write_text('[Default Applications]\n'+''.join(
            t+'='+ALT+';\n' for t in TYPES.values()), encoding='utf8')
        run('update-desktop-database', str(apps))


def probe():
    # A fresh unprivileged reader per phase; never set a default or execute a handler.
    home = Path(os.environ['HOME'])
    require(os.getuid() == 10001 and home.resolve(strict=True) == home
            and re.fullmatch(r'/tmp/dtk-upgrade-[\w-]+/(clean|choice)', str(home)), 'private HOME required')
    if sys.argv[2] == 'init':
        fixtures(home, home.name == 'choice')
        return
    gio = c.CDLL('libgio-2.0.so.0')
    ptr, string = c.c_void_p, c.c_char_p

    def bind(name, result, *args):
        f = getattr(gio, name)
        f.restype, f.argtypes = result, args
        return f

    guess = bind('g_content_type_guess', ptr, string, ptr, c.c_size_t, ptr)
    default = bind('g_app_info_get_default_for_type', ptr, string, c.c_int)
    get_id = bind('g_app_info_get_id', string, ptr)
    cmd = bind('g_app_info_get_commandline', string, ptr)
    out = {}
    for ext, mime in {**TYPES, '.草稿.json': 'application/json'}.items():
        path = home/('合成 # 50%'+ext)
        t = guess(os.fsencode(path), None, 0, None)
        require(t, 'GIO could not inspect '+ext)
        app = default(mime.encode() if ext in TYPES else c.string_at(t), 0)
        out[ext] = [c.string_at(t).decode(), (get_id(app) or b'').decode() if app else '',
                    (cmd(app) or b'').decode() if app else '']
        bind('g_free', None, ptr)(t)
        if app:
            bind('g_object_unref', None, ptr)(app)
    print(json.dumps(out))


def validate(state, native, preference):
    for ext, mime in TYPES.items():
        guessed, identifier, command = state[ext]
        require((guessed == mime) == native, 'stale or missing MIME mapping '+ext)
        require(identifier != LEGACY+'.desktop', 'legacy took over '+ext)
        if not native:
            require(identifier != APP, 'uninstalled handler still default '+ext)
        elif preference:
            require(identifier == ALT, 'explicit preference displaced '+ext)
        else:
            require(identifier == APP and command == str(BIN)+' %f', 'clean GIO default mismatch '+ext)


def snapshot(work):
    return {p: (p.lstat().st_ino, p.lstat().st_mtime_ns, digest(p))
            for p in work.rglob('*') if p.is_file() and not p.is_symlink()
            and (p.suffix in TYPES or p.name.endswith('.草稿.json') or p.name == 'mimeapps.list')}


def check_package(path, name, arch, expected):
    require(path.is_file() and not path.is_symlink() and digest(path) == expected, 'untrusted package')
    for field, value in [('Package', name), ('Architecture', arch)]:
        require(run('dpkg-deb', '-f', path, field) == value, 'unexpected '+field)
    # Both preview channels have a control file only. Refuse maintainer scripts.
    import tarfile
    import io
    data = sp.check_output(['dpkg-deb', '--ctrl-tarfile', path], timeout=15)
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        require(sorted(archive.getnames()) == ['.', './control'] and archive.getmember('./control').isfile(),
                'unexpected control members')
    return run('dpkg-deb', '-f', path, 'Version')


def installed_legacy():
    require(run('dpkg-query', '-W', '-f=${Status} ${Version}', LEGACY)
            == 'install ok installed '+LEGACY_VERSION, 'legacy broken')
    paths = [Path(line) for line in run('dpkg-query', '-L', LEGACY).splitlines()]
    # Excluded documentation may be absent from minimal rootfs images.
    files = {p: (p.stat().st_mode, digest(p)) for p in paths if p.is_file() and not p.is_symlink()}
    for p in ('/usr/bin/'+LEGACY, '/usr/share/applications/'+LEGACY+'.desktop',
              '/opt/'+LEGACY+'/electron', '/opt/'+LEGACY+'/resources/app/index.html'):
        require(Path(p) in files, 'missing legacy file '+p)
    return files


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=('upgrade', 'coexist'))
    parser.add_argument('candidate_sha')
    parser.add_argument('elf_sha')
    args = parser.parse_args()
    require(os.getuid() == 0 and Path('/.dockerenv').is_file()
            and os.environ.get('GITHUB_ACTIONS') == 'true' and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted'
            and set(os.listdir('/sys/class/net')) == {'lo'} and not os.getenv('DISPLAY')
            and not os.getenv('WAYLAND_DISPLAY')
            and not any(shutil.which(x) for x in ('g++', 'gcc', 'qmake6', 'dpkg-shlibdeps'))
            and re.search(r'^ID="?deepin"?$', Path('/etc/os-release').read_text(), re.M),
            'requires a fresh offline GitHub hosted Deepin runtime container')
    arch = run('dpkg', '--print-architecture')
    require({'amd64':'x86_64', 'arm64':'aarch64'}.get(arch) == os.uname().machine, 'native arch only')
    old, new, legacy = map(Path, ('/previous.deb', '/letter-preview.deb', '/legacy.deb'))
    candidate = check_package(new, NAME, arch, args.candidate_sha)
    require(re.fullmatch('[a-f0-9]{64}', args.elf_sha), 'invalid ELF digest')
    require(check_package(legacy, LEGACY, arch, LEGACY_SHA[arch]) == LEGACY_VERSION, 'wrong legacy release')
    if args.mode == 'upgrade':
        previous = check_package(old, NAME, arch, OLD[arch]['21a383a1'])
        require(previous == '1.6.17~dtk.preview.1'
                and sp.run(['dpkg', '--compare-versions', candidate, 'gt', previous]).returncode == 0,
                f'{candidate} must upgrade {previous}')
    else:
        require(not old.exists(), 'unexpected old DTK package in coexist mode')
    for package in (NAME, LEGACY):
        require(sp.run(['dpkg-query', '-W', package], capture_output=True).returncode == 1, 'not a clean image')
    with tempfile.TemporaryDirectory(prefix='dtk-upgrade-', dir='/tmp') as root:
        work = Path(root)
        os.chown(work, 10001, 10001)
        homes = [work/'clean', work/'choice']

        def inspect(home, stage):
            return run('setpriv', '--reuid=10001', '--regid=10001', '--clear-groups', '--no-new-privs',
                       'env', '-i', 'HOME='+str(home), 'XDG_CONFIG_HOME='+str(home/'config'),
                       'XDG_DATA_HOME='+str(home/'data'), 'XDG_CACHE_HOME='+str(home/'cache'),
                       'XDG_RUNTIME_DIR='+str(home), 'PATH=/usr/bin:/bin', 'LANG=C.UTF-8',
                       'python3', '-IB', __file__, '--probe', stage)

        for home in homes:
            home.mkdir(mode=0o700)
            os.chown(home, 10001, 10001)
            inspect(home, 'init')
        saved = snapshot(work)
        require(len(saved) == 7, 'two draft triples and one preference required')
        run('dpkg', '-i', legacy)
        keep = installed_legacy()
        print(arch, LEGACY_VERSION, LEGACY_SHA[arch], len(keep), 'legacy files', flush=True)

        baseline = {}

        def check(stage, native):
            for home in homes:
                state = json.loads(inspect(home, stage))
                print(arch, stage, home.name, state, flush=True)
                validate(state, native, home.name == 'choice')
                if stage == 'baseline':
                    baseline[home] = state
                require(state['.草稿.json'] == baseline[home]['.草稿.json'], 'JSON file association changed')
                if stage == 'removed':
                    require(state == baseline[home], 'GIO defaults did not return to baseline')
            require(saved == snapshot(work), 'draft or preference changed at '+stage)
            require(keep == installed_legacy(), 'legacy changed at '+stage)

        check('baseline', False)
        prior_elf = None
        if args.mode == 'upgrade':
            run('dpkg', '-i', old)
            require(run('dpkg-query', '-W', '-f=${Status} ${Version}', NAME) == 'install ok installed '+previous,
                    'previous version not installed')
            check('previous', True)
            prior_elf = digest(BIN)
            print('Verified 21a383a1', OLD[arch]['21a383a1'], previous, '->', candidate, flush=True)
        run('dpkg', '-i', new)
        require(run('dpkg-query','-W','-f=${Status} ${Version}',NAME) == 'install ok installed '+candidate,
                'candidate not configured')
        require(digest(BIN) == args.elf_sha != prior_elf, 'installed ELF did not change as expected')
        check(args.mode, True)
        run('dpkg', '--purge', NAME)
        require(not BIN.exists(), 'native executable left over')
        check('removed', False)
        print('PASS coexistence', arch, candidate, 'GIO, drafts, preferences and legacy files retained')
        if args.mode == 'upgrade':
            print('PASS DTK upgrade', previous, '->', candidate, arch)
        else:
            print('NOT TESTED: DTK upgrade (daily coexistence only)')


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--legacy-sha':
        print(LEGACY_SHA[sys.argv[2]])
    elif sys.argv[1:2] == ['--probe']:
        probe()
    else:
        main()
