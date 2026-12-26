"""Installed, isolated X11 only. Exercise Open With without setting a default."""
import ctypes as c
import os
from pathlib import Path
import signal
import subprocess as sp
import tempfile
import time

APP = b'io.github.XXTX_TOP.LetterDraft.desktop'
BIN = b'/usr/bin/letter-dtk-editor'


def _launch(path, mime):
    # Use the system library directly: the runtime image need not have the
    # gio command, PyGObject, a compiler or a second desktop installed.
    glib = c.CDLL('libgio-2.0.so.0')
    ptr, string, integer = c.c_void_p, c.c_char_p, c.c_int

    def function(name, result, *args):
        fn = getattr(glib, name)
        fn.restype, fn.argtypes = result, args
        return fn

    guess = function('g_content_type_guess', ptr, string, ptr, c.c_size_t, ptr)
    known = function('g_app_info_get_all_for_type', ptr, string)
    at = function('g_list_nth_data', ptr, ptr, c.c_uint)
    identifier = function('g_app_info_get_id', string, ptr)
    filename = function('g_desktop_app_info_get_filename', string, ptr)
    command = function('g_app_info_get_commandline', string, ptr)
    callback = c.CFUNCTYPE(None, ptr, integer, ptr)
    start = function('g_desktop_app_info_launch_uris_as_manager', integer,
                     ptr, ptr, ptr, integer, ptr, ptr, callback, ptr, ptr)
    guessed = guess(os.fsencode(path), None, 0, None)
    try:
        if not guessed or c.string_at(guessed) != mime:
            raise AssertionError('installed MIME cache did not recognize ' + path.suffix)
    finally:
        function('g_free', None, ptr)(guessed)

    apps = known(mime)
    uri = c.create_string_buffer(path.as_uri().encode('ascii'))
    uris = function('g_list_append', ptr, ptr, ptr)(None, uri)
    pids = []
    try:
        index = 0
        while (app := at(apps, index)):
            if identifier(app) == APP:
                break
            index += 1
        if not app or filename(app) != b'/usr/share/applications/' + APP or command(app) != BIN + b' %f':
            raise AssertionError('installed editor not found in Open With for ' + path.suffix)
        # G_SPAWN_DO_NOT_REAP_CHILD. Track this launch, never a title match alone.
        receive = callback(lambda _app, pid, _data: pids.append(pid))
        if not start(app, uris, None, 2, None, None, receive, None, None) or len(pids) != 1 or pids[0] <= 1:
            raise AssertionError('expected one desktop launch')
        return pids[0]
    finally:
        function('g_list_free', None, ptr)(uris)
        function('g_list_free_full', None, ptr, ptr)(apps, glib.g_object_unref)


def exact_argv(raw, path):
    if raw != BIN + b'\0' + os.fsencode(path) + b'\0':
        raise AssertionError('desktop %f did not pass exactly the original local path')


def samples(root, legacy, initial, revised, first_text, second_text):
    if first_text == second_text:
        raise AssertionError('same-name samples must differ')
    cases = []
    for folder, source, body, kind in [('甲 组', initial, first_text, b'letter'),
                                      ('乙 组', revised, second_text, b'letter'),
                                      ('丙 组', legacy, '此处不应随联系函改变。', b'draft')]:
        (root / folder).mkdir()
        path = root / folder / ('复查 #1 50% %20' + source.suffix)
        data = source.read_bytes()
        path.write_bytes(data)
        cases.append((path, data, body, b'application/x-letter-assistant-' + kind))
    return cases


def exercise(api, legacy, initial, revised, first_text, second_text):
    home = api['HOME']
    if not (Path('/.dockerenv').is_file() and os.getuid() == 10001 and
            os.environ.get('QT_QPA_PLATFORM') == 'xcb' and home == Path(os.environ['HOME'])
            and home.parent.parent == Path('/tmp') and home.parent.name.startswith('letter-dtk.')
            and home.name in ('desktop-1', 'desktop-2') and home.resolve(strict=True) == home):
        raise RuntimeError('requires the private installed-test session')
    x, key, copied = api['x'], api['key'], api['copied']
    with tempfile.TemporaryDirectory(dir=home, prefix='入口 %23 # ') as tmp:
        cases = samples(Path(tmp), legacy, initial, revised, first_text, second_text)
        for path, _, body, mime in cases:
            pid = _launch(path, mime)
            try:
                deadline = time.monotonic() + 6
                while time.monotonic() < deadline:
                    try:
                        wid = x('getactivewindow')
                        if x('getwindowpid', wid) == str(pid) and path.name in x('getwindowname', wid):
                            break
                    except sp.CalledProcessError:
                        pass
                    time.sleep(.08)
                else:
                    raise AssertionError('no focused window from desktop launch')
                exact_argv((Path('/proc') / str(pid) / 'cmdline').read_bytes(), path)
                key('alt+b')
                copied(body)
                key('ctrl+w')
                deadline = time.monotonic() + 5
                while time.monotonic() < deadline:
                    done, status = os.waitpid(pid, os.WNOHANG)
                    if done:
                        pid = None
                        if status != 0:
                            raise AssertionError('desktop-launched editor exited abnormally')
                        break
                    time.sleep(.05)
                else:
                    raise AssertionError('desktop-launched editor did not close')
            finally:
                if pid is not None and os.waitpid(pid, os.WNOHANG)[0] == 0:
                    os.kill(pid, signal.SIGKILL)  # only our still-unreaped child
                    os.waitpid(pid, 0)
        for path, data, _, _ in cases:
            if path.read_bytes() != data:
                raise AssertionError('Open With changed a sample')
    print('PASS GIO Open With: two MIME registrations, exact %f, same names, distinct bodies and intact bytes')
