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

    # Read the private display's clipboard only through the explicit action.
    key('alt+b', 'ctrl+End')
    note = '【值班复核】'
    api['clipboard'](note)
    key('ctrl+shift+v')
    copied(draft['body'] + note)
    key('F6')
    copied(draft['body'] + note)
    key('shift+F6', 'ctrl+z')
    copied(draft['body'])
    if '•' in name():
        raise AssertionError('plain paste undo missed the original checkpoint')
    print('PASS explicit plain paste shortcut, preview and checkpoint undo')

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

    # Simulate the desktop's %f invocation with a single argument (no shell).
    # Keep the original instance open to catch focus and instance mix-ups.
    check_local_launch(api, copy, draft['title'], text)
    if original != (saved.read_bytes(), other.read_bytes()) or '•' in name():
        raise AssertionError('external launch modified the first editor or original files')


def check_local_launch(api, path, title, body):
    x, key, wait = api['x'], api['key'], api['wait_for']
    first = api['window']
    before = path.read_bytes()
    child = subprocess.Popen([api['app'].args[0], str(path)], cwd=api['HOME'])
    try:
        def find_loaded():
            if child.poll() is not None:
                raise AssertionError(f'file launch exited prematurely: {child.returncode}')
            try:
                ids = x('search', '--onlyvisible', '--all', '--pid', child.pid, '--name', '值班')
            except subprocess.CalledProcessError as error:
                if error.returncode != 1:
                    raise
                return False
            return next((w for w in ids.splitlines()
                         if w != first and x('getwindowname', w).startswith(path.name)), False)

        target = wait('new process opened the given Chinese path', find_loaded)
        x('windowactivate', '--sync', target)
        wait('launched draft focus', lambda: x('getactivewindow') == target)
        key('alt+t')
        api['copied'](title)
        key('alt+b')
        api['copied'](body)
        key('F6')
        api['copied'](body)
        key('F6')
        api['copied'](title)
        if x('getactivewindow') != target or '•' in x('getwindowname', target):
            raise AssertionError('file launch did not leave the new instance clean and active')
        key('alt+F4')
        if child.wait(timeout=5) != 0 or path.read_bytes() != before:
            raise AssertionError('file launch changed the saved copy or failed to exit')
    finally:
        if child.poll() is None:
            child.terminate()
            child.wait(timeout=5)
    x('windowactivate', '--sync', first)
    wait('returned to original draft', lambda: x('getactivewindow') == first)
    print('PASS single local %f argument in second process, title, body, preview and unchanged bytes')
