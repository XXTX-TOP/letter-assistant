#!/bin/sh
# One synthetic window. QTemporaryDir isolates the app; the outer directory
# also catches caches created by the loader before the app starts.
set -eu
exec python3 -IB - "${1:?expected the DTK6 editor executable}" <<'PY'
import os
import subprocess
import sys
import tempfile

binary = os.path.abspath(sys.argv[1])
with tempfile.TemporaryDirectory(prefix='letter-window-smoke-', dir=os.path.realpath('/tmp')) as root:
    env = os.environ.copy()
    for key in ('DISPLAY', 'WAYLAND_DISPLAY', 'SESSION_MANAGER', 'XAUTHORITY'):
        env.pop(key, None)
    for key in ('HOME', 'XDG_RUNTIME_DIR', 'TMPDIR', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME',
                'XDG_DATA_HOME', 'XDG_STATE_HOME'):
        env[key] = root
    env.update(DBUS_SESSION_BUS_ADDRESS='unix:path=' + root + '/no-bus', QT_SCALE_FACTOR='2')

    def run(platform, *extra):
        return subprocess.run([binary, '--self-test', *extra], cwd=root,
                              env=dict(env, QT_QPA_PLATFORM=platform), timeout=20,
                              stdout=subprocess.PIPE, text=True)

    for args in [('offscreen;minimal',), ('offscreen', '-platform', 'minimal')]:
        if run(*args).returncode != 2:
            sys.exit('expected platform or argument rejection before GUI startup')
    for bad in ('relative.ladraft', '/tmp/../ambiguous.ladraft', '//host/path.ladraft',
                '/tmp/other.json', '/tmp/upper.LADRAFT', 'file:///tmp/remote.ladraft'):
        if subprocess.run([binary, bad], cwd=root, timeout=3,
                          env=dict(env, QT_QPA_PLATFORM='offscreen')).returncode != 2:
            sys.exit('unexpected command-line input accepted')
    result = run('offscreen')
    print(result.stdout, end='')
    result.check_returncode()
    version = subprocess.check_output([sys.executable, '-IB', 'packaging/linux/dtk/editor/build-editor.py',
                                       '--version'], text=True).strip()
    if result.stdout.splitlines().count('DTK6 editor version ' + version) != 1:
        sys.exit('compiled editor does not match the source preview version')
    for marker in ('DTK6 native menu actions, pane focus and cancelled close OK',
                   'DTK6 Chinese local draft, copy-only drop, cancel, duplicate and undo OK',
                   'DTK6 body integration OK',
                   'DTK6 find delay invalidated on blur and synthetic preedit OK',
                   'DTK6 body find, no hit and selection restore OK',
                   'DTK6 letter find forward/back wrap, jump and redo preserved OK',
                   'DTK6 explicit body plain paste, URL rejection, preview and undo OK',
                   'DTK6 letter form OK: 13 fields, draft, Word, no overwrite, cancel, undo, IME',
                   'DTK6 legacy notice copy dirty, blocked switch, undo, reopen and original intact OK',
                   'DTK6 announcement, reminder and N1 notice isolated across restore OK',
                   'DTK6 notice fields, composition, preview, new-only export, undo and reopen OK',
                   'DTK6 window self-test OK'):
        if marker not in result.stdout.splitlines():
            sys.exit('missing receipt: ' + marker)
PY
