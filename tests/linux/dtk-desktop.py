"""Drive the unmodified DTK executable through X11 on a disposable hosted VM."""
import json
import os
import re
import runpy
import subprocess as sp
import sys
import time
import traceback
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
    # xclip writes the selection verbatim. Do not strip boundary whitespace.
    got = sp.check_output(['xclip', '-selection', 'clipboard', '-out'], timeout=5).decode('utf-8')
    if got != expected:
        raise AssertionError(f'expected {expected!r}, clipboard read {got!r}')


def geometry():
    # Xdotool double counts the Openbox decoration on these reparented
    # clients. Use the client origin on the root window for pixel probes.
    info = run('xwininfo', '-id', window, '-stats')
    return [int(re.search(re.escape(field) + r':\s*(-?\d+)', info)[1])
            for field in ('Absolute upper-left X', 'Absolute upper-left Y', 'Width', 'Height')]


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


def appended_ink(before, after, scale):
    # For this short, unwrapped fixture the two characters must add ink just
    # beyond the last line. A changed border, title or caret is insufficient.
    gray = before.convert('L')
    ink = gray.point(lambda v: 255 if v < 180 else 0)
    bounds = ink.getbbox()
    if not bounds:
        return False
    bottom = bounds[3]
    top = max(0, bottom - 16 * scale)
    right = ink.crop((0, top, ink.width, bottom)).getbbox()[2]
    area = (right, top, right + 38 * scale, bottom + 3 * scale)
    added = ImageChops.subtract(gray.crop(area), after.crop(area).convert('L'))
    mask = added.point(lambda v: 255 if v > 64 else 0)
    rect = mask.getbbox()
    return bool(rect and rect[2] - rect[0] >= 12 * scale
                and rect[3] - rect[1] >= 6 * scale and mask.histogram()[255] >= 20 * scale**2)


def expect_pane(label, box, expected):
    def match():
        current = frame(None).crop(box)
        return not ImageChops.difference(current, expected).getbbox()
    wait_for(label, match)
    if ImageChops.difference(frame(label).crop(box), expected).getbbox():
        raise AssertionError(label + ' changed again before capture')


def map_window():
    global window
    window = x('search', '--sync', '--onlyvisible', '--all', '--pid', app.pid, '--name', '新草稿').splitlines()[0]
    x('windowactivate', '--sync', window)
    wait_for('initial focus', lambda: x('getactivewindow') == window)
    resize(1080, 680)


def exercise():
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
    # This is the client area; exclude the toolbar and the window decoration.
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
    wait_for('append two glyphs in preview',
             lambda: appended_ink(before, frame(None).crop(box), SCALE))
    committed = frame('committed').crop(box)
    if not appended_ink(before, committed, SCALE):
        raise AssertionError('commit not visible in captured frame')
    run('fcitx5-remote', '-c')
    click(.74, .5)
    copied(TEXT + '中国')
    # Clear the read-only pane's selection before comparing its rendered text.
    click(.84, .64)
    key('alt+b', 'ctrl+z')
    expect_pane('undone', box, before)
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
    expect_pane('title-cancelled', box, before)
    copied(TITLE[:2], select=False)
    copied(TITLE)
    print('PASS cancel preedit restores selected title and full text')
    key('Home', 'shift+Right', 'shift+Right')
    run('fcitx5-remote', '-o')
    run('fcitx5-remote', '-s', 'pinyin')
    wait_for('active title replacement', lambda: run('fcitx5-remote', '-n') == 'pinyin')
    x('type', '--delay', '85', 'zhongguo')
    key('space')
    # The preview heading is a QLabel, so copying the title editor cannot
    # establish that its 2-character replacement also reached the preview.
    heading = (box[0], box[1], box[2], top + h * 14 // 100)
    original_heading = before.crop((0, 0, before.width, heading[3] - heading[1]))
    if original_heading.convert('L').getextrema()[0] >= 180:
        raise AssertionError('title sample missed original ink')

    def changed_heading():
        visible = frame(None).crop(heading)
        return (visible.convert('L').getextrema()[0] < 180 and
                ImageChops.difference(visible, original_heading).getbbox())
    wait_for('changed heading before another key', changed_heading)
    frame('title-committed')
    run('fcitx5-remote', '-c')
    copied('中国' + TITLE[2:])
    key('ctrl+z')
    expect_pane('title-undone', heading, original_heading)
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
    click(.84, .64)
    key('alt+t')
    saved_view = frame(None).crop(box)
    print('PASS restore wide preview text after viewport changes')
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
    expect_pane('original-restored', box, saved_view)
    key('alt+t')
    copied(TITLE)
    key('alt+b')
    copied(TEXT)
    click(.75, .55)
    copied(TEXT)
    frame('reopened')
    click(.84, .64)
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
    def repainted_revision():
        visible = frame(None).crop(box)
        diff = ImageChops.difference(saved_view, visible)
        split = heading[3] - heading[1]
        if (diff.crop((0, 0, diff.width, split)).getbbox() and
                diff.crop((0, split, diff.width, diff.height)).getbbox()):
            return visible
    revised_view = wait_for('edited title and body', repainted_revision)
    dialog('ctrl+s', revision)
    wait_for('save edited copy', revision.is_file)
    revised = dict(expected, title=TITLE + note, body=TEXT + extra)
    if dest.read_bytes() != original or json.loads(revision.read_text(encoding='utf8')) != revised:
        raise AssertionError('edited draft lost changes or altered the original')
    key('ctrl+n')
    wait_for('clear revision', lambda: '新草稿' in x('getwindowname', window))
    dialog('ctrl+o', revision)
    wait_for('reopen revision', lambda: revision.name in x('getwindowname', window))
    expect_pane('revision-restored', box, revised_view)
    key('alt+t')
    copied(revised['title'])
    key('alt+b')
    copied(revised['body'])
    click(.75, .55)
    copied(revised['body'])
    frame('revision')
    print('PASS edit reopened file, save a revision, original bytes unchanged and revision reloaded')


def verify_restarted_copy(raw):
    path = HOME / 'vm-recovered.ladraft'
    if not raw or path.is_symlink() or path.read_bytes() != raw:
        raise AssertionError('saved copy changed at process exit')
    doc = json.loads(raw)
    dialog('ctrl+o', path)
    wait_for('saved copy in fresh instance', lambda: x('getwindowname', window).startswith(path.name))
    key('alt+t')
    copied(doc['title'])
    key('alt+b')
    copied(doc['body'])
    click(.75, .55)
    copied(doc['body'])
    click(.84, .64)
    frame('restart-recovered')
    if path.read_bytes() != raw or any(HOME.glob('.la-*')):
        raise AssertionError('reopen wrote the copy or left a staging file')


def run_window(part, originals=None, recovery=None):
    global app
    print('X11 exercise', part)
    app = sp.Popen([sys.argv[1]], cwd=HOME)
    try:
        map_window()
        run('fcitx5-remote', '-c')
        result = None
        if part == 'baseline':
            exercise()
        elif part == 'restart':
            verify_restarted_copy(recovery)
        else:
            revision = HOME / 'vm-revision.ladraft'
            dialog('ctrl+o', revision)
            wait_for('clean revision', lambda: revision.name in x('getwindowname', window))
            actions = Path(__file__).with_name(f'dtk-{part}-actions.py')
            result = runpy.run_path(str(actions))['exercise'](globals())
        key('alt+F4')
        if app.wait(timeout=5) != 0:
            raise RuntimeError('unclean window close')
        if originals and any(path.read_bytes() != data for path, data in originals.items()):
            raise AssertionError('an original was modified by ' + part)
        if part == 'restart':
            path = HOME / 'vm-recovered.ladraft'
            if path.read_bytes() != recovery:
                raise AssertionError('closing fresh editor changed recovered copy')
            path.unlink()
            print('PASS new process reopened edited copy, exact title, body, preview and original file bytes')
        return result
    except Exception:
        frame('failure-' + part)
        sp.run(['xwininfo', '-root', '-tree'], timeout=3)
        raise
    finally:
        if app.poll() is None:
            app.terminate()
            app.wait(timeout=5)


if __name__ == '__main__':
    if (not Path('/.dockerenv').exists() or os.getuid() == 0 or not HOME.is_relative_to('/tmp')
            or os.environ.get('QT_QPA_PLATFORM') != 'xcb' or SCALE not in (1, 2)
            or not re.fullmatch(r':[0-9]+', os.environ['DISPLAY'])):
        sys.exit('only a private virtual X11 display is supported')
    dpy = display.Display()
    try:
        run_window('baseline')
        # Start a fresh editor with the actual files written above for each
        # scenario. One broken interaction must not mask the other failures.
        originals = {p: p.read_bytes() for p in (HOME / 'vm-test.ladraft', HOME / 'vm-revision.ladraft')}
        failures = []
        for part in ('preedit', 'body', 'file', 'window'):
            try:
                result = run_window(part, originals)
                if part == 'file':
                    run_window('restart', originals, result)
            except Exception:
                failures.append(part)
                traceback.print_exc()
                if any(not p.is_file() or p.read_bytes() != data for p, data in originals.items()):
                    raise AssertionError('cannot continue with damaged fixture drafts')
        if failures:
            raise AssertionError('failed interactions: ' + ', '.join(failures))
        print(f'PASS real X11 desktop {SCALE}x')
    finally:
        dpy.close()
