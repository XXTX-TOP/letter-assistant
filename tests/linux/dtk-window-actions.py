"""Extra X11 checks after dtk-desktop.py has reopened its saved synthetic draft."""
import json
import subprocess
import time


def exercise(api):
    x, key, wait = api['x'], api['key'], api['wait_for']
    copied, paste, frame = api['copied'], api['paste'], api['frame']
    window, scale, home = api['window'], api['SCALE'], api['HOME']
    api['resize'](490, 680)

    def name():
        return x('getwindowname', window)

    # Coordinates in the client area, not the window manager's decoration.
    # This fixture uses Deepin 25, Noto CJK and the two pinned Xvfb scales.
    def button(command):
        center = {'new': 20, 'open': 66, 'save': 118, 'preview': 170}[command]
        x('mousemove', '--window', window, center * scale, 25 * scale, 'click', 1)
        time.sleep(.15)

    def focused(title=None):
        try:
            active = x('getactivewindow')
            if title is None:
                return active == window
            return active != window and title in x('getwindowname', active)
        except subprocess.CalledProcessError:
            return False  # The file chooser is handing focus to the prompt.

    def choose(path, action='打开草稿'):
        wait('file chooser', lambda: focused(action))
        time.sleep(.4)
        key('ctrl+a')
        paste(str(path))
        key('Return')

    def back():
        wait('focus returns to draft', focused)

    saved = home / 'vm-revision.ladraft'
    other = home / 'vm-test.ladraft'
    copy = home / '值班 复核 #1.ladraft'
    original = saved.read_bytes(), other.read_bytes()
    draft = json.loads(original[0])
    if saved.name not in name() or '•' in name() or copy.exists():
        raise AssertionError('expected a clean, reopened revision in a fresh display')

    # Verify actual focus, including the read-only preview, using distinct
    # title/body strings and a complete cycle in both directions.
    key('alt+t', 'F6')
    copied(draft['body'])
    key('F6')
    copied(draft['body'])
    key('F6')
    copied(draft['title'])
    key('shift+F6')
    copied(draft['body'])
    key('shift+F6', 'shift+F6')
    copied(draft['title'])
    if '•' in name():
        raise AssertionError('pane navigation changed the saved draft')
    print('PASS narrow F6 and Shift+F6 wrap through title, body and preview')

    # Leave a selection in the edit field. Hiding the focused read-only pane
    # must return to that exact selection, not the first titlebar action.
    key('alt+b', 'ctrl+End', 'shift+Left')
    api['click'](.55, .81)
    copied(draft['body'])
    button('preview')
    frame('actions-hidden')
    copied(draft['body'][-1], select=False)
    api['click'](.55, .81)  # The same spot now belongs to the writable body.
    key('ctrl+End')
    extra = '【修改待保存】'
    paste(extra)
    text = draft['body'] + extra
    copied(text)
    key('ctrl+shift+p')
    api['click'](.55, .81)
    copied(text)
    key('ctrl+shift+p')
    copied(text)  # No click to refocus the editor.
    button('preview')
    key('alt+t', 'Home', 'shift+Right')
    button('preview')
    key('ctrl+shift+p')
    copied(draft['title'][0], select=False)
    print('PASS narrow preview button and shortcut, editor selection, title focus and hidden edit')

    def cancel(label, prompt='草稿尚未保存'):
        wait(label, lambda: focused(prompt))
        if label == 'close':
            frame('actions-confirm')
        key('Escape')
        back()
        if saved.name not in name() or '•' not in name():
            raise AssertionError('lost current modified draft after ' + label)
        key('alt+t')
        copied(draft['title'])
        key('alt+b')
        copied(text)
        print('PASS retained unsaved title and body after cancelling', label)

    button('new')
    cancel('new button')
    key('ctrl+n')
    cancel('new shortcut')
    button('open')
    choose(other)
    cancel('switch drafts')
    key('ctrl+o')
    cancel('open dialog', '打开草稿')
    key('ctrl+s')
    cancel('save dialog', '另存草稿')
    key('F10')
    time.sleep(.25)
    frame('dde-menu')
    key('Home', 'Return')
    cancel('native menu new')
    key('ctrl+w')
    cancel('close shortcut')
    key('ctrl+q')
    cancel('quit shortcut')
    key('alt+F4')
    cancel('close')
    key('ctrl+z')
    copied(draft['body'])
    if '•' in name():
        raise AssertionError('undo did not return to the saved checkpoint')
    key('ctrl+shift+z')
    copied(text)

    button('save')
    choose(copy, '另存草稿')
    back()
    wait('toolbar save', lambda: copy.is_file() and copy.name in name() and '•' not in name())
    if json.loads(copy.read_bytes()) != dict(draft, body=text):
        raise AssertionError('toolbar save changed title or text')
    button('new')
    wait('toolbar new', lambda: '新草稿' in name() and '•' not in name())
    button('open')
    choose(copy)
    back()
    wait('toolbar reopen', lambda: copy.name in name())
    copied(draft['title'])  # Open focuses the title without Alt+T.
    key('alt+b')
    copied(text)
    api['click'](.55, .81)
    copied(text)
    if original != (saved.read_bytes(), other.read_bytes()) or '•' in name():
        raise AssertionError('toolbar sequence changed an original or left a dirty copy')
    frame('actions-reopened')
    print('PASS narrow toolbar save, new, reopen, exact preview and originals, undo/redo after cancel')
