"""Fcitx5 on the private session bus. No clipboard or Unicode injection."""
import json
import re
import subprocess as sp
import time

from PIL import ImageChops

# At 1280x800 with kiosk-shell and 1x, exclude borders, caret and toolbar.
PAPER = (718, 98, 1100, 225)
ROW = (718, 112, 855, 148)
EDIT = (10, 152, 160, 182)


def check_keys(log):
    # Wayland evdev codes: zhong, left button, guo, left button, space.
    events = re.findall(r'wl_(keyboard|pointer)[@#]\d+\.(?:key|button)\(\d+,\s*\d+,\s*(\d+),\s*1\)', log)
    downs = [int(code) if device == 'keyboard' else 'mouse' + code for device, code in events]
    if downs != [44, 35, 24, 49, 34, 'mouse272', 34, 22, 24, 'mouse272', 57]:
        raise AssertionError(f'unexpected Wayland composition input: {downs}')
    return downs


def editor_focused(log):
    # The first keyboard enter belongs to the main editor, before any modal.
    # Weston kiosk-shell may drop focus instead of restoring it when a
    # dialog surface is destroyed. Do not send Undo to an unfocused shell.
    events = re.findall(rb'wl_keyboard[@#]\d+\.(enter|leave)\(\d+,\s*wl_surface[@#](\d+)', log)
    return bool(events and events[0][0] == b'enter' and events[-1] == events[0])


def check_copy(data, expected):
    draft = json.loads(data)
    if draft.get('title') != 'draft731' or draft.get('body') != 'letter731\n' + expected:
        raise AssertionError('saved title or complete body differs from expected composition')
    return draft['body']


def preview_hidden(now):
    # In the single-pane layout the title field spans the old preview.
    # Its lower edge crosses the first text row. Accept that edge only if
    # it is a continuous grey rule. Require empty title, body and gutter.
    image = now.convert('L')
    edge = image.crop((640, 104, 1200, 105)).getextrema()
    empty = ((718, 55, 1100, 83), (718, 98, 1100, 104),
             (718, 105, 1100, 225), (710, 170, 716, 474))
    return (edge[0] == edge[1] and 150 <= edge[0] <= 190
            and all(image.crop(box).getextrema()[0] > 190 for box in empty))


def same_paper(base, now):
    return not ImageChops.difference(base.crop(PAPER), now.crop(PAPER)).getbbox()


def letters(before, after, region):
    diff = ImageChops.subtract(before.crop(region).convert('L'), after.crop(region).convert('L'))
    bits = diff.point(lambda n: 255 if n > 70 else 0)
    box = bits.getbbox()
    return bool(box and box[2]-box[0] >= 16 and box[3]-box[1] >= 7 and bits.histogram()[255] >= 45)


def exercise(home, trace, process, wait, keys, frame, save):
    def remote(*args):
        return sp.check_output(['fcitx5-remote', *args], timeout=3, text=True).strip()

    def toggle():
        sp.run(['xdotool', 'mousemove', '170', '25', 'click', '1'], timeout=4, check=True)
        time.sleep(.25)

    def copy(name, expected):
        target = home / (name + '.ladraft')
        if target.exists() or target.is_symlink():
            raise AssertionError('expected a new synthetic file')
        # Wait for the modal window to take keyboard focus before naming it.
        pos = trace.stat().st_size
        keys('ctrl+s')
        wait('Wayland save dialog', lambda: re.search(
            rb'wl_keyboard[@#]\d+\.enter\(', trace.read_bytes()[pos:]))
        # The test owns this fresh HOME. Type an absolute ASCII file name,
        # independent of the toolkit's default Documents directory.
        keys('ctrl+a')
        sp.run(['xdotool', 'type', '--delay', '38', str(target)], check=True, timeout=5)
        keys('Return')
        wait('saved ' + name, target.is_file)
        if target.is_symlink() or target.stat().st_size > 4096:
            raise AssertionError('unexpected save target')
        return check_copy(target.read_bytes(), expected)

    plugin = re.search(r'/platforminputcontexts/(libfcitx5platforminputcontextplugin\.so)\b',
                       (process / 'maps').read_text())
    if not plugin:
        raise RuntimeError('Qt 6 Fcitx5 input plugin not mapped by the Wayland editor')
    base = frame()
    if base.crop(PAPER).convert('L').getextrema()[0] >= 150:
        raise AssertionError('expected the visible first line in the preview')
    remote('-o')
    try:
        remote('-s', 'pinyin')
        wait('Fcitx5 pinyin', lambda: remote('-n') == 'pinyin')
        start = trace.stat().st_size
        keys(*'zhong')
        first = frame()
        if not same_paper(base, first) or not letters(base, first, EDIT):
            raise AssertionError('missing preedit or premature preview update')
        toggle()
        wait('preview hidden during preedit', lambda: preview_hidden(frame()))
        save('ime-hidden.png', frame())
        keys(*'guo')
        toggle()
        wait('preview shown during preedit', lambda: same_paper(base, frame()))
        pending = frame()
        save('ime-pending.png', pending)
        if not same_paper(base, pending) or not letters(base, pending, EDIT):
            raise AssertionError('composition lost or exposed after toggle')
        keys('space')
        wait('confirmed text in preview', lambda: letters(base, frame(), ROW))
        committed = frame()
        save('ime-committed.png', committed)
        if not all(letters(base, committed, box) for box in (EDIT, ROW)):
            raise AssertionError('confirmed ink missing in editor or preview')
        events = check_keys(trace.read_bytes()[start:].decode(errors='replace'))
    finally:
        remote('-c')
    # Only read the files written through the real dialog. The expected
    # Chinese string is never passed to any input command.
    confirmed = copy('confirmed731', '中国')
    # Composition, preview, and the saved draft were all verified above.
    # A click on the empty part of the same text line reactivates the
    # window without a key, selection, mutation, or second Undo.
    reactivated = not editor_focused(trace.read_bytes())
    if reactivated:
        sp.run(['xdotool', 'mousemove', '270', '165', 'click', '1'], check=True, timeout=4)
        wait('editor activated after save', lambda: editor_focused(trace.read_bytes()))
    offset = trace.stat().st_size
    keys('alt+b', 'ctrl+z')
    undo_trace = trace.read_bytes()[offset:]
    pressed = [int(k) for k in re.findall(rb'wl_keyboard[@#]\d+\.key\(\d+,\s*\d+,\s*(\d+),\s*1\)', undo_trace)]
    if pressed[-2:] != [29, 44] or pressed.count(44) != 1:
        raise AssertionError(f'expected one Ctrl+Z after save, got {pressed}')
    wait('one undo restored preview', lambda: same_paper(base, frame()))
    undone = frame()
    save('ime-undone.png', undone)
    if not same_paper(base, undone) or letters(base, undone, EDIT):
        raise AssertionError('one undo left text in the editor or preview')
    reverted = copy('reverted731', '')
    print('PASS DTK Wayland Fcitx5 zhong / toggle / guo / toggle / space, exact 中国 and one undo')
    return dict(plugin=plugin[1], engine='pinyin', presses=events, confirmed=confirmed,
                reactivatedAfterSave=reactivated, undoPresses=pressed, undone=reverted)
