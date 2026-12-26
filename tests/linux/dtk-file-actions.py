"""Run after the revision was reopened by dtk-desktop.py, on its private X11 display."""
import json
import os
import re
import subprocess
import time
from pathlib import Path


def exercise(api):
    home = api['HOME']
    if (not Path('/.dockerenv').is_file() or os.getuid() != 10001
            or not re.fullmatch(r'/tmp/letter-dtk\.[\w-]+/desktop-[12]', str(home))
            or home.resolve(strict=True) != home or str(home) != os.environ.get('HOME')
            or os.environ.get('QT_QPA_PLATFORM') != 'xcb'
            or not re.fullmatch(r':[0-9]+', os.environ.get('DISPLAY', ''))):
        raise RuntimeError('requires the isolated DTK desktop test')

    return _check_actions(api)


def _check_actions(api):
    home, window = api['HOME'], api['window']
    x, key, wait = api['x'], api['key'], api['wait_for']
    paste, copied, click = api['paste'], api['copied'], api['click']
    original, revision = home / 'vm-test.ladraft', home / 'vm-revision.ladraft'
    cancelled, broken = home / 'vm-cancelled.ladraft', home / 'vm-broken.ladraft'
    recovery = home / 'vm-recovered.ladraft'
    saved = {p: p.read_bytes() for p in (original, revision)}
    doc = json.loads(saved[revision])
    marker = '【未保存的校对】'
    if saved[original] == saved[revision] or cancelled.exists() or recovery.exists():
        raise AssertionError('expected the original and its distinct revision')

    def active(title=None):
        # Openbox can briefly have no active window when a modal goes away.
        try:
            wid = x('getactivewindow')
            if title is None:
                return wid == window
            if wid != window and title in x('getwindowname', wid):
                return wid
            return False
        except subprocess.CalledProcessError:
            return False

    def check(dirty, path=revision):
        expected = ('• ' if dirty else '') + path.name
        wait('revision and modification indicator', lambda: x('getwindowname', window).startswith(expected))
        if any(p.read_bytes() != data for p, data in saved.items()):
            raise AssertionError('file action changed an existing draft')
        if set(home.glob('*.ladraft')) != files or any(home.glob('.la-*')):
            raise AssertionError('unexpected saved copy or staging file')
        body = doc['body'] + (marker if dirty or path == recovery else '')
        key('alt+t')
        copied(doc['title'])
        key('alt+b')
        copied(body)
        click(.75, .55)
        copied(body)

    def attempt(action, target, label):
        key(action)
        dialog = wait('file chooser', lambda: active('打开草稿' if action == 'ctrl+o' else '另存草稿'))
        time.sleep(.4)  # Match the main driver's wait for the filename field.
        key('ctrl+a')
        paste(str(target))
        copied(str(target))
        if x('getactivewindow') != dialog:
            raise AssertionError('filename field lost focus before file action')
        if target == cancelled:
            api['frame'](label)
            key('Escape')
        else:
            key('Return')
            # Do not accept an overwrite confirmation or an unsaved-changes prompt.
            wait('draft retained warning', lambda: active('当前草稿已保留'))
            api['frame'](label)
            key('Escape')
        wait('return to editor', active)
        check(True)
        print('PASS', label, 'kept unsaved revision, preview and original files')

    saved[broken] = saved[revision].rstrip()[:-1]  # Truncate the closing brace.
    with broken.open('xb') as file:
        file.write(saved[broken])
    files = set(home.glob('*.ladraft'))
    check(False)
    key('alt+b', 'ctrl+End')
    paste(marker)
    check(True)
    attempt('ctrl+s', cancelled, 'save-cancel')
    attempt('ctrl+s', original, 'save-exists')
    attempt('ctrl+o', broken, 'open-broken')

    # Undo the same edit across all three dialogs. Prove editing still works.
    key('alt+b', 'ctrl+z')
    check(False)
    key('alt+b', 'ctrl+End')
    paste(marker)
    check(True)
    key('alt+b', 'ctrl+z')
    check(False)
    # Exercise the real save/open dialogs, then let the driver close the
    # process and reopen the exact same bytes in another instance.
    key('alt+b', 'ctrl+End')
    paste(marker)
    api['dialog']('ctrl+s', recovery)
    wait('save after failed open', recovery.is_file)
    saved[recovery] = recovery.read_bytes()
    files.add(recovery)
    if json.loads(saved[recovery]) != dict(doc, body=doc['body'] + marker):
        raise AssertionError('post-error save changed the edited document')
    key('ctrl+n')
    wait('clear edited copy', lambda: '新草稿' in x('getwindowname', window))
    api['dialog']('ctrl+o', recovery)
    check(False, recovery)
    api['dialog']('ctrl+o', revision)
    check(False)
    broken.unlink()
    print('PASS after three rejected actions, edited copy saved and reopened, originals intact')
    print('PASS editor remains usable, revision restored and clean')
    return saved[recovery]
