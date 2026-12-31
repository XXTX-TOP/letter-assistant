"""One disposable Xvfb session per case. Never run against an existing desktop."""
import hashlib
import json
import os
import runpy
import re
import subprocess as sp
import sys
import time
from pathlib import Path

from PIL import ImageGrab

HOME = Path.home()
OUT = Path(sys.argv[2])
DOWNLOADS = HOME/'Downloads'
RUNTIME = HOME/'run'
verify = runpy.run_path(str(Path(__file__).with_name('word-ui-verify.py')))['verify']
clock = time.monotonic_ns


def screenshot(name):
    image = ImageGrab.grab(xdisplay=os.environ['DISPLAY'])
    assert image.size == (1600, 1000)
    image.save(OUT/(name+'.png'))
    return image


def xdo(*args, search=False):
    result = sp.run(['xdotool', *map(str, args)], text=True, stdout=sp.PIPE, timeout=3)
    if search and result.returncode == 1:
        return ''
    result.check_returncode()
    return result.stdout.strip()


def wait_for(probe, label, interval=.005):
    deadline = clock()+20_000_000_000
    while clock() < deadline:
        if app.poll() is not None:
            raise RuntimeError('editor exited with '+str(app.returncode))
        value = probe()
        if value:
            return value
        time.sleep(interval)
    raise TimeoutError(label)


def signal(name):
    path = HOME/(name+'.json')
    wait_for(path.exists, name)
    return json.loads(path.read_bytes())


def dialog():
    # PID and mapped X window title together exclude renderer modals and
    # other processes in the disposable X session.
    return xdo('search', '--onlyvisible', '--all', '--pid', app.pid,
               '--name', '^另存文件$', search=True)


def geometry_of(window):
    info = sp.check_output(['xwininfo', '-id', str(window)], text=True, timeout=3)
    fields = ('Absolute upper-left X', 'Absolute upper-left Y', 'Width', 'Height')
    return {key: int(re.search(re.escape(label) + r':\s*(-?\d+)', info)[1])
            for key, label in zip(('X', 'Y', 'WIDTH', 'HEIGHT'), fields)}


def activate(window):
    xdo('windowactivate', '--sync', window)
    assert xdo('getactivewindow') == str(window)


def chooser_point(image, geometry, cancel):
    # The pinned Ubuntu GTK theme has bottom-right LTR action buttons. Require
    # both labels inside the mapped chooser, never click an unrecognised surface.
    x, y, w, h = [int(geometry[k]) for k in ('X', 'Y', 'WIDTH', 'HEIGHT')]
    assert w >= 480 and h >= 260 and x >= 0 and y >= 0
    assert x+w <= image.width and y+h <= image.height
    points = [(x+w-dx, y+h-23) for dx in (139, 49)]
    for cx, cy in points:
        label = image.crop((cx-35, cy-11, cx+35, cy+11)).convert('L')
        # Exact title and process id are checked independently. Dark label
        # pixels and a light button background protect against a blank chooser.
        black, white = label.getextrema()
        assert black < 140 and white > 194, ('missing chooser label', cx, cy, black, white)
    return points[0 if cancel else 1]


def choose(target, cancel):
    assert not dialog() and not list(DOWNLOADS.iterdir())
    main = target['window']
    # The window manager reparents both windows. Read client geometry, not
    # the title bars, and do not send any input until the right one is active.
    activate(main)
    geometry = geometry_of(main)
    rect = target['rect']
    menu = int(geometry['HEIGHT']) - rect['h']
    assert int(geometry['WIDTH']) == rect['w'] and 0 <= menu < 100, (geometry, rect)
    point = (rect['x'], rect['y'] + menu)
    print('X11 menu inset', menu, 'target', point, flush=True)
    xdo('mousemove', '--window', main, *point)
    time.sleep(.15)
    hover = 'cancel-hover' if cancel else 'save-hover'
    (HOME/(hover+'.moved')).touch()
    assert signal(hover)['hit'], 'pointer missed the visible export button'
    start = clock()
    xdo('mousedown', 1, 'mouseup', 1)
    try:
        window = wait_for(dialog, 'native save dialog')
    except TimeoutError:
        # Isolated synthetic Electron process only. Do not inspect a host desktop.
        print('Mapped editor windows', xdo('search', '--onlyvisible', '--pid', app.pid,
              'getwindowname', '%@', search=True), flush=True)
        raise
    shown = clock()
    assert window.isdecimal() and int(window) != main
    activate(window)
    time.sleep(.5)  # chooser directory load, paint and screenshot outside both spans
    screen = screenshot('cancel-dialog' if cancel else 'save-dialog')
    active = dialog()
    private, = RUNTIME.glob('letter-private-*')
    assert private.is_dir() and not private.is_symlink() and private.stat().st_mode & 0o077 == 0
    entries = sorted((p.name, p.lstat().st_size) for p in DOWNLOADS.iterdir())
    # A transient X11 mapping can be replaced when the directory finishes
    # loading. Do not send keys to an unrelated window, even on the private VM.
    print('Chooser state', dict(initial=window, mapped=active, focused=xdo('getwindowfocus'),
                                output=entries, privateCount=len(list(private.iterdir()))), flush=True)
    assert active == window, 'The verified save dialog changed while loading'
    assert not entries, 'An output appeared before the user chose a destination'
    assert not list(private.iterdir()), 'Download started before confirmation'
    spans = {'menuInsetPx': menu, 'hoverConfirmed': True, 'clickToDialogMs': (shown-start)/1e6, 'dialogXid': int(window)}
    # Escape can be consumed by GTK's filename field on a bare X server.
    # Use the actual buttons for both operations, independent of keyboard focus.
    bounds = geometry_of(window)
    x, y = chooser_point(screen, bounds, cancel)
    xdo('mousemove', '--sync', x, y)
    assert dialog() == window
    pointer = dict(s.split('=', 1) for s in xdo('getmouselocation', '--shell').splitlines())
    assert (int(pointer['X']), int(pointer['Y'])) == (x, y)
    assert xdo('getactivewindow') == window
    time.sleep(.18)
    print('Active chooser', window, bounds, pointer, flush=True)
    spans['action'] = 'Cancel' if cancel else 'Save'
    spans['buttonCenter'] = [x, y]
    if cancel:
        xdo('mousedown', 1, 'sleep', '.09', 'mouseup', 1)
        # A window disappearing in the middle of an X_QueryTree search is
        # not a reliable closed signal. Check this specific client's map state.
        def closed():
            info = sp.run(['xwininfo', '-id', window], capture_output=True, text=True, timeout=3)
            return info.returncode != 0 or 'Map State: IsUnMapped' in info.stdout
        try:
            wait_for(closed, 'GTK Cancel button did not close chooser', .04)
        except TimeoutError:
            print('After cancel', xdo('getactivewindow'), dialog(), flush=True)
            raise
        (HOME/'cancel.picked').touch()
        return spans
    # Keep the default synthetic filename in the isolated Downloads directory.
    # Production publishes via link(2) after the completed download. Read exactly
    # once. Reject a partial publication rather than retrying until it looks good.
    start = clock()
    xdo('mousedown', 1, 'sleep', '.055', 'mouseup', 1)
    file = wait_for(lambda: next(DOWNLOADS.glob('*.docx'), None), 'DOCX publication', .001)
    raw = file.read_bytes()
    read = clock()
    assert file.is_file() and not file.is_symlink()
    (OUT/'export.docx').write_bytes(raw)
    spans['confirmToReadMs'] = (read-start)/1e6
    spans['excludedDialogMs'] = (start-shown)/1e6
    evidence = verify(raw, target)
    receipt = signal('done')
    assert receipt == {'state': 'completed', 'received': len(raw), 'bytes': len(raw),
                       'registered': 1, 'archives': 1, 'name': file.name, 'sha': hashlib.sha256(raw).hexdigest()}, receipt
    evidence['receipt'] = receipt
    wait_for(lambda: list(DOWNLOADS.iterdir()) == [file] and not dialog(), 'download cleanup')
    screenshot('saved')
    return spans, evidence


def exercise():
    count = {'plain': 1, 'photos': 3}[HOME.name]
    for page in range(count, 0, -1):
        signal('page'+str(page))
        time.sleep(.2)
        screenshot('preview-'+str(page))
        (HOME/('shot'+str(page))).touch()
    spec = signal('ready')
    assert spec['previewPages'] == count
    cancelled = choose(spec, True)
    current = signal('cancelled')
    assert not dialog(), 'Save dialog still visible after cancellation'
    assert not list(DOWNLOADS.iterdir()), 'Unexpected file after cancelling export'
    wait_for(lambda: not any(RUNTIME.glob('letter-private-*/*')), 'discard private bytes after cancellation')
    assert current['transfers'] == current['registered'] == current['archives'] == 0
    cancelled.update(registered=0, archives=0, transfers=0)
    assert current['window'] == spec['window']
    screenshot('cancelled')
    timings, evidence = choose({**spec, **current}, False)
    activate(current['window'])
    xdo('key', 'ctrl+w')
    assert app.wait(timeout=10) == 0
    assert not list(RUNTIME.glob('letter-private-*')), 'private downloads remain after exit'
    return {**spec, 'sample': HOME.name, 'run': os.environ['GITHUB_RUN_ID'],
            'privateSpoolCleared': True, 'cancelled': cancelled, 'save': timings, 'verified': evidence, 'embeddedFonts': False,
            'measurement': 'Monotonic X11 input command to visible chooser / first DOCX read; '
                           'includes xdotool dispatch and polling. Save is a retry after cancel.',
            'wordPagination': 'not measured'}


if __name__ == '__main__':
    if (not __debug__ or os.getenv('GITHUB_ACTIONS') != 'true' or
            os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted' or
            not HOME.parent.name.startswith('word-ui.') or not os.environ['DISPLAY'].startswith(':') or
            os.getuid() == 0 or [s.split(':')[0].strip() for s in Path('/proc/net/dev').read_text().splitlines()[2:]] != ['lo']):
        raise SystemExit('requires isolated GitHub-hosted word-ui-run.sh')
    # A bare X server lacks WM_TAKE_FOCUS for the GTK modal transient.
    wm = sp.Popen(['openbox', '--sm-disable'])
    for _ in range(150):
        if '_NET_SUPPORTING_WM_CHECK(WINDOW)' in sp.check_output(
                ['xprop', '-root', '_NET_SUPPORTING_WM_CHECK'], text=True, timeout=3):
            break
        time.sleep(.02)
    else:
        raise RuntimeError('missing disposable window manager')
    app = sp.Popen([sys.argv[1], '--ozone-platform=x11', '--force-device-scale-factor=1',
                    str(Path(__file__).with_name('word-ui-entry.cjs'))])
    try:
        report = json.dumps(exercise(), ensure_ascii=False, indent=2)
        (OUT/'result.json').write_text(report+'\n')
        print(report, flush=True)
    except Exception:
        screenshot('failure')
        raise
    finally:
        if app.poll() is None:
            app.kill()
            app.wait()
        if wm.poll() is None:
            wm.terminate()
            wm.wait(timeout=4)
