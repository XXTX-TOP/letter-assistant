"""Drive Weston from its private outer display. The editor only sees Wayland."""
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import subprocess as sp
import sys
import time
from contextlib import contextmanager

from PIL import Image, ImageChops

PROOF = runpy.run_path(str(Path(__file__).with_name('wayland-protocol.py')))['proof']
PINYIN = runpy.run_path(str(Path(__file__).with_name('dtk-wayland-pinyin.py')))
SIZE = (1280, 800)
SOCKET = 'dtk-weston'
OUT = Path('/evidence')


def client_env(outer):
    env = dict(outer)
    for key in ('DISPLAY', 'XAUTHORITY', 'WAYLAND_SOCKET', 'SESSION_MANAGER'):
        env.pop(key, None)
    env.update(QT_QPA_PLATFORM='wayland', QT_IM_MODULE='fcitx', WAYLAND_DISPLAY=SOCKET, WAYLAND_DEBUG='client',
               XDG_CURRENT_DESKTOP='Weston', XDG_SESSION_TYPE='wayland',
               QT_WAYLAND_DISABLE_WINDOWDECORATION='1', LIBGL_ALWAYS_SOFTWARE='1')
    return env


def filtered_messages(trace):
    # Exclude unrelated diagnostics and clipboard/keyboard-map payloads.
    lines = [line for line in trace.splitlines() if re.search(
        r'\b(?:xdg_wm_base|xdg_surface|wl_surface|wl_keyboard|wl_pointer)[#@]\d+\.'
        r'(?:get_xdg_surface|get_toplevel|configure|ack_configure|destroy|attach|commit|enter|key|button)\(', line)]
    return '\n'.join(lines) + '\n'


def protocol(trace):
    text = filtered_messages(trace)
    result = PROOF(text)
    enter = re.search(r'wl_keyboard([#@]\d+)\.enter\(', text)
    if not enter or not re.search(r'wl_keyboard' + re.escape(enter[1]) + r'\.key\(', text[enter.end():]):
        raise AssertionError('missing Wayland keyboard events')
    # Replay the mapping without pre-input frames. A cursor surface, null
    # attachment or a commit without a fresh window buffer cannot pass.
    start = text.index('.key(', enter.end())
    mapping = [line for line in text[:start].splitlines()
               if '.attach(' not in line and '.commit(' not in line]
    PROOF('\n'.join(mapping) + '\n' + text[start:])
    result['windowBufferAfterInput'] = True
    return result, text


def ink(before, after, box):
    # Count dark strokes added to the rendered screen, excluding a lone caret.
    delta = ImageChops.subtract(before.crop(box).convert('L'), after.crop(box).convert('L'))
    pixels = delta.point(lambda n: 255 if n > 80 else 0)
    bounds = pixels.getbbox()
    if not bounds:
        return None
    l, t, r, b = bounds
    count = pixels.histogram()[255]
    if r - l < 32 or b - t < 6 or count < 60 or count > .85 * (r-l) * (b-t):
        return None
    return dict(x=box[0]+l, y=box[1]+t, width=r-l, height=b-t, pixels=count)


def pair(before, after, heading=False):
    if before.size != SIZE or after.size != SIZE:
        raise ValueError('unexpected Weston frame size')
    left = ink(before, after, (0, 40, 340, 210) if heading else (0, 80, 340, 400))
    right = ink(before, after, (820, 40, 1120, 210) if heading else (638, 80, 1030, 400))
    if not left or not right:
        return None
    if not heading and (max(left['height'], right['height']) > 42 or
                        abs(left['width'] - right['width']) > 6 or
                        abs(left['pixels'] - right['pixels']) > 45):
        return None
    return dict(editor=left, preview=right)


def restored(base, edited, now):
    region = (638, 80, 1030, 400)
    if (not ImageChops.difference(base.crop(region), now.crop(region)).getbbox()
            and pair(now, edited)):
        return now
    return None


def save(name, data):
    with (OUT / ('dtk-wayland-' + name)).open('xb') as f:
        if isinstance(data, Image.Image):
            data.save(f, 'PNG')
        else:
            f.write(data.encode())
        os.fchmod(f.fileno(), 0o644)


@contextmanager
def running(command, log, env):
    with log.open('xb') as stream:
        proc = sp.Popen(command, env=env, cwd=log.parent, stdout=stream, stderr=sp.STDOUT)
        try:
            yield proc
        except Exception:
            print(log.read_bytes()[-2300:].decode(errors='replace'), file=sys.stderr)
            raise
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=3)
                except sp.TimeoutExpired:
                    proc.kill()
                    proc.wait()


def exercise(binary, home):
    from Xlib import X, display
    dpy = display.Display()
    root = dpy.screen().root
    weston = ['weston', '--no-config', '--backend=x11-backend.so', '--renderer=pixman',
              '--shell=kiosk-shell.so', '--width=1280', '--height=800',
              '--idle-time=0', '--socket=' + SOCKET]
    trace = home / 'client.log'
    app = None

    def wait(label, probe):
        until = time.monotonic() + 8
        while time.monotonic() < until:
            for proc in (server, ime, app):
                if proc and proc.poll() is not None:
                    raise RuntimeError(f'{proc.args[0]} exited during {label}: {proc.returncode}')
            value = probe()
            if value:
                return value
            time.sleep(.09)
        raise TimeoutError(label)

    def output():
        if not (home / SOCKET).is_socket():
            return None
        for window in root.query_tree().children:
            geo = window.get_geometry()
            if ((geo.width, geo.height) == SIZE and window.get_attributes().map_state == X.IsViewable):
                return window

    def frame():
        buf = root.get_image(0, 0, *SIZE, X.ZPixmap, 0xffffffff)
        if buf.depth != 24 or len(buf.data) != SIZE[0]*SIZE[1]*4:
            raise RuntimeError('unexpected outer display format')
        return Image.frombytes('RGB', SIZE, buf.data, 'raw', 'BGRX')

    def keys(*items):
        sp.run(['xdotool', 'key', '--delay', '65', *items], check=True, timeout=5)
        time.sleep(.22)

    def mapped():
        try:
            return PROOF(trace.read_text(errors='replace'))
        except AssertionError:
            return None

    with running(weston, home / 'server.log', os.environ) as server, \
            running(['fcitx5', '--disable=cloudpinyin'], home / 'ime.log', os.environ) as ime:
        # Calling fcitx5-remote before registration can activate a second
        # daemon. Query the bus itself, binding readiness to our own PID.
        def owns_bus():
            reply = sp.run(['dbus-send', '--session', '--print-reply', '--reply-timeout=2000',
                            '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus',
                            'org.freedesktop.DBus.GetConnectionUnixProcessID',
                            'string:org.fcitx.Fcitx5'], timeout=3, capture_output=True)
            if reply.returncode:
                return False
            match = re.search(rb'uint32\s+(\d+)\s*$', reply.stdout)
            if not match or int(match[1]) != ime.pid:
                raise AssertionError('unexpected Fcitx5 owner on the private session bus')
            return True

        wait('own private Fcitx bus', owns_bus)
        wait('responsive Fcitx', lambda: sp.run(
            ['fcitx5-remote'], timeout=3, capture_output=True).returncode == 0)
        sp.run(['fcitx5-remote', '-c'], timeout=3, check=True)
        win = wait('Weston output', output)
        win.set_input_focus(X.RevertToParent, X.CurrentTime)
        dpy.sync()
        with running([str(binary)], trace, client_env(os.environ)) as app:
            wait('xdg toplevel buffer', mapped)
            wait('Wayland keyboard focus', lambda: re.search(
                r'wl_keyboard[#@]\d+\.enter\(', trace.read_text(errors='replace')))
            process = Path('/proc') / str(app.pid)
            initial = dict(row.split(b'=', 1) for row in (process/'environ').read_bytes().split(b'\0') if row)
            if (initial.get(b'QT_QPA_PLATFORM') != b'wayland' or initial.get(b'WAYLAND_DISPLAY') != SOCKET.encode()
                    or {b'DISPLAY', b'XAUTHORITY', b'WAYLAND_SOCKET'}.intersection(initial)):
                raise RuntimeError('client display was not isolated')
            maps = (process/'maps').read_text()
            plugin = re.search(r'/platforms/(libqwayland[\w-]*\.so)\b', maps)
            if not plugin or '/platforms/libqxcb.so' in maps:
                raise RuntimeError('native Qt Wayland plugin required')
            try:
                time.sleep(.65)
                empty = frame()
                keys('alt+t', *'draft731')
                title = wait('title in both panes', lambda: pair(empty, frame(), True))
                titled = frame()
                keys('alt+b', *'letter731', 'Return')
                wait('first preview line', lambda: ink(titled, frame(), (638, 80, 1030, 400)))
                base = frame()
                save('base.png', base)
                keys(*'sample731')

                def changed():
                    now = frame()
                    metrics = pair(base, now)
                    return (now, metrics) if metrics else None

                edited, body = wait('second line of text in both panes', changed)
                save('typed.png', edited)
                keys('shift+Home', 'BackSpace')
                save('restored.png', wait('preview restored after deletion',
                                          lambda: restored(base, edited, frame())))
                pinyin = PINYIN['exercise'](home, trace, process, wait, keys, frame, save)
                proof, messages = protocol(trace.read_text(errors='replace'))
                save('protocol.log', messages)
                report = dict(editorSHA256=hashlib.sha256(binary.read_bytes()).hexdigest(),
                              compositor='Weston', platform='wayland', plugin=plugin[1],
                              displayPresent=False, title=title, secondLine=body,
                              previewRestored=True, pinyin=pinyin, wayland=proof, keyboardEvents=True)
                if app.poll() is not None or server.poll() is not None:
                    raise RuntimeError('editor or compositor exited before verification')
                probe = runpy.run_path(str(Path(__file__).with_name('dtk-session-proof.py')))['probe']
                print('DTK host evidence', json.dumps(probe(report, server), ensure_ascii=False))
                save('result.json', json.dumps(report, indent=2) + '\n')
                print('PASS DTK Wayland Weston', json.dumps(report))
            except Exception:
                save('failure.png', frame())
                if not (OUT / 'dtk-wayland-protocol.log').exists():
                    save('protocol.log', filtered_messages(trace.read_text(errors='replace')))
                raise


if __name__ == '__main__':
    private = Path.home()
    if (not Path('/.dockerenv').is_file() or os.getuid() != 10001 or
            not re.fullmatch(r'/tmp/dtk-wl\.[A-Za-z0-9]{8}', str(private)) or
            os.environ.get('XDG_RUNTIME_DIR') != str(private) or
            private.stat().st_uid != os.getuid() or private.stat().st_mode & 0o077 or
            not re.fullmatch(r':\d+', os.environ.get('DISPLAY', '')) or
            not os.environ.get('XAUTHORITY') or (private / SOCKET).exists()):
        raise SystemExit('requires the private DTK Weston driver')
    exercise(Path(sys.argv[1]), private)
