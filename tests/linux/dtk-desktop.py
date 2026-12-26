"""Drive the unmodified DTK executable through X11 on a disposable hosted VM."""
import json
import os
import re
import runpy
import subprocess as sp
import sys
import time
from pathlib import Path

from PIL import Image, ImageChops
from Xlib import X, display

HOME = Path(os.environ['HOME'])
SCALE = int(os.environ['QT_SCALE_FACTOR'])
OUT = Path('/evidence')
TITLE = '关于园区设施巡查的通知'
TEXT = '各工作组：\n请于周五前完成巡查，并复核第 12 项。\n巡查组（合成示例）'


def run(*args):
    return sp.check_output(args, timeout=5, text=True).strip()


def x(*args):
    return run('xdotool', *map(str, args))


def wait_for(reason, probe, limit=6):
    end = time.monotonic() + limit
    while time.monotonic() < end:
        if app.poll() is not None:
            raise RuntimeError(f'editor exited {app.returncode} during {reason}')
        result = probe()
        if result:
            return result
        time.sleep(0.08)
    raise RuntimeError('timeout: ' + reason)


def key(*keys):
    x('key', '--clearmodifiers', '--delay', 50, *keys)
    time.sleep(0.1)


def clipboard(text):
    # xclip forks its selection owner; do not inherit an open CI log pipe.
    sp.run(['xclip', '-selection', 'clipboard', '-in', '-target', 'UTF8_STRING'],
           input=text.encode(), timeout=5, check=True, stdout=sp.DEVNULL, stderr=sp.DEVNULL)


def paste(text):
    clipboard(text)
    key('ctrl+v')


def copied(expected, *, select=True):
    clipboard('not-selected')
    if select:
        key('ctrl+a')
    key('ctrl+c')
    got = run('xclip', '-selection', 'clipboard', '-out')
    if got != expected:
        raise AssertionError(f'expected {expected!r}, clipboard read {got!r}')


def geometry():
    fields = dict(line.split('=', 1) for line in x('getwindowgeometry', '--shell', window).splitlines())
    return [int(fields[k]) for k in ('X', 'Y', 'WIDTH', 'HEIGHT')]


def frame(name):
    screen = dpy.screen()
    w, h = screen.width_in_pixels, screen.height_in_pixels
    data = screen.root.get_image(0, 0, w, h, X.ZPixmap, 0xffffffff)
    if data.depth != 24 or len(data.data) != w * h * 4:
        raise RuntimeError('expected 24-bit Xvfb TrueColor')
    image = Image.frombytes('RGB', (w, h), data.data, 'raw', 'BGRX')
    if name:
        destination = OUT / f'{name}-{SCALE}x.png'
        image.save(destination)
        destination.chmod(0o644)
    return image


def resize(width, height):
    x('windowsize', window, width * SCALE, height * SCALE)
    x('windowmove', window, 40 * SCALE, 40 * SCALE)
    time.sleep(.4)
    left, top, w, h = geometry()
    print('X11 window bounds', left, top, w, h)
    if (w, h) != (width * SCALE, height * SCALE):
        raise AssertionError('requested window bounds not applied')


def click(fx, fy):
    left, top, w, h = geometry()
    x('mousemove', left + int(w * fx), top + int(h * fy), 'click', 1)
    time.sleep(.1)


def dialog(action, filename):
    key(action)
    wait_for('file dialog', lambda: x('getactivewindow') != window)
    time.sleep(.4)
    key('ctrl+a')
    paste(str(filename))
    key('Return')
    wait_for('return to editor', lambda: x('getactivewindow') == window)


def exercise():
    global window
    window = x('search', '--sync', '--onlyvisible', '--all', '--pid', app.pid, '--name', '新草稿').splitlines()[0]
    x('windowactivate', '--sync', window)
    wait_for('initial focus', lambda: x('getactivewindow') == window)
    resize(1080, 680)
    key('alt+t')
    paste(TITLE)
    copied(TITLE)
    key('Tab')
    paste(TEXT)
    copied(TEXT)
    key('ctrl+End')
    print('PASS mapped native window, Chinese title and body clipboard')

    # The live preview must repaint after commit, without a click or next key.
    # Count pixels only inside the right document pane, excluding the IME popup.
    left, top, w, h = geometry()
    # Window-manager decoration height is in X pixels, not Qt device units.
    # Include the first rows at both scales (the third row can end before h/5).
    box = (left + w * 57 // 100, top + h // 10, left + w * 97 // 100, top + h * 9 // 10)
    before = frame('filled').crop(box)
    if before.convert('L').getextrema()[0] >= 180:
        raise AssertionError('preview check did not include any text')
    run('fcitx5-remote', '-o')
    run('fcitx5-remote', '-s', 'pinyin')
    wait_for('active pinyin', lambda: run('fcitx5-remote', '-n') == 'pinyin')
    x('type', '--delay', '85', 'zhongguo')
    time.sleep(.25)
    composing = frame('candidate')
    if ImageChops.difference(composing.crop(box), before).getbbox():
        raise AssertionError('preedit changed the visible preview')
    key('space')
    change = wait_for('paint right pane', lambda: ImageChops.difference(
        frame(None).crop(box), before).getbbox())
    print('Committed ink within preview', box, change)
    frame('committed')
    run('fcitx5-remote', '-c')
    click(.74, .5)
    copied(TEXT + '中国')
    key('alt+b', 'ctrl+z')
    copied(TEXT)
    print('PASS Fcitx 5 Pinyin → 中国, preview repaint and exact text, undo')

    key('alt+t', 'Home', 'shift+Right', 'shift+Right')
    run('fcitx5-remote', '-o')
    run('fcitx5-remote', '-s', 'pinyin')
    wait_for('active title pinyin', lambda: run('fcitx5-remote', '-n') == 'pinyin')
    x('type', '--delay', '90', 'zhong')
    time.sleep(.25)
    key('Escape')
    run('fcitx5-remote', '-c')
    copied(TITLE[:2], select=False)
    copied(TITLE)
    print('PASS cancel preedit restores selected title and full text')
    key('Home', 'shift+Right', 'shift+Right')
    run('fcitx5-remote', '-o')
    run('fcitx5-remote', '-s', 'pinyin')
    wait_for('active title replacement', lambda: run('fcitx5-remote', '-n') == 'pinyin')
    x('type', '--delay', '85', 'zhongguo')
    key('space')
    run('fcitx5-remote', '-c')
    copied('中国' + TITLE[2:])
    key('ctrl+z')
    copied(TITLE)
    print('PASS confirmed title replaces selected text once and one undo restores it')

    resize(490, 680)
    frame('narrow')
    click(.55, .81)
    copied(TEXT)
    key('ctrl+shift+p')
    time.sleep(.15)
    frame('hidden')
    key('ctrl+shift+p')
    resize(1080, 680)
    click(.75, .55)
    copied(TEXT)
    print('PASS vertical preview at narrow width, hide/show, restore wide preview')
    dest = HOME / 'vm-test.ladraft'
    dialog('ctrl+s', dest)
    wait_for('new saved copy', dest.is_file)
    expected = {'format': 'letter-assistant.dtk.text', 'version': 1, 'body': TEXT, 'title': TITLE}
    if json.loads(dest.read_text(encoding='utf8')) != expected:
        raise AssertionError('saved text or schema changed')
    key('ctrl+n')
    wait_for('new draft', lambda: '新草稿' in x('getwindowname', window))
    dialog('ctrl+o', dest)
    wait_for('reopened', lambda: dest.name in x('getwindowname', window))
    key('alt+t')
    copied(TITLE)
    click(.75, .55)
    copied(TEXT)
    frame('reopened')
    print('PASS visible save dialog, file contents, new draft, open dialog and exact preview')

    # Continue from the reopened file. Do not seed the revision from JSON.
    original = dest.read_bytes()
    revision = HOME / 'vm-revision.ladraft'
    note = '（复核稿）'
    extra = '\n复核结果：第 12 项已登记。'
    key('alt+t', 'End')
    paste(note)
    key('alt+b', 'ctrl+End')
    paste(extra)
    dialog('ctrl+s', revision)
    wait_for('save edited copy', revision.is_file)
    revised = dict(expected, title=TITLE + note, body=TEXT + extra)
    if dest.read_bytes() != original or json.loads(revision.read_text(encoding='utf8')) != revised:
        raise AssertionError('edited draft lost changes or altered the original')
    key('ctrl+n')
    wait_for('clear revision', lambda: '新草稿' in x('getwindowname', window))
    dialog('ctrl+o', revision)
    wait_for('reopen revision', lambda: revision.name in x('getwindowname', window))
    key('alt+t')
    copied(revised['title'])
    key('alt+b')
    copied(revised['body'])
    click(.75, .55)
    copied(revised['body'])
    frame('revision')
    print('PASS edit reopened file, save a revision, original bytes unchanged and revision reloaded')


if __name__ == '__main__':
    if (not Path('/.dockerenv').exists() or os.getuid() == 0 or not HOME.is_relative_to('/tmp')
            or os.environ.get('QT_QPA_PLATFORM') != 'xcb' or SCALE not in (1, 2)
            or not re.fullmatch(r':[0-9]+', os.environ['DISPLAY'])):
        sys.exit('only a private virtual X11 display is supported')
    dpy = display.Display()
    app = sp.Popen([sys.argv[1]], cwd=HOME)
    try:
        exercise()
        for part in ('body', 'file', 'window'):
            print('X11 exercise', part)
            actions = Path(__file__).with_name(f'dtk-{part}-actions.py')
            runpy.run_path(str(actions))['exercise'](globals())
        key('alt+F4')
        if app.wait(timeout=5) != 0:
            raise RuntimeError('unclean window close')
        print(f'PASS real X11 desktop {SCALE}x')
    except Exception:
        frame('failure')
        sp.run(['xwininfo', '-root', '-tree'], timeout=3)
        raise
    finally:
        if app.poll() is None:
            app.terminate()
            app.wait(timeout=5)
        dpy.close()
