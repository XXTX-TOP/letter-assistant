"""Installed editor only. Called inside the disposable dtk-letter-actions session."""
import json
import os
from pathlib import Path
import re
import subprocess as sp
import tempfile
import time


def require(condition, message):
    if not condition:
        raise AssertionError(message)


TEXT = '中国\n照明巡查甲\n水表巡查乙\n门禁巡查丙\n' + '合成行\n' * 15 + '末行'
DATE = '2024-02-29'


def fixture(letter, title):
    if letter:
        fields = dict(subject=title, to='合成乙组', org='合成甲组', branch='', agent='', receiver='',
                      level='普通', stem='LH', seq='001', date=DATE, body=TEXT, closing='', attachment='')
        return dict(format='letter-assistant.dtk.letter', version=1, fields=fields)
    return dict(format='letter-assistant.dtk.text', version=1, title=title, body=TEXT)


def exercise(api):
    home, scale = api['HOME'], api['SCALE']
    require(Path('/.dockerenv').is_file() and os.getuid() == 10001 and scale in (1, 2)
            and os.environ.get('QT_QPA_PLATFORM') == 'xcb' and os.environ.get('QT_IM_MODULE') == 'fcitx'
            and re.fullmatch(r':[0-9]+', os.environ.get('DISPLAY', ''))
            and home == Path(os.environ['HOME']) == home.resolve(strict=True)
            and re.fullmatch(r'/tmp/letter-dtk\.[\w-]+/desktop-' + str(scale), str(home)),
            'only the isolated installed X11 session is supported')
    with tempfile.TemporaryDirectory(prefix='find-', dir=home) as tmp:
        for letter in (False, True):
            check(api, Path(tmp), letter)


def check(api, root, letter):
    key, copied, paste, x, wait, frame, run = (api[name] for name in
        ('key', 'copied', 'paste', 'x', 'wait_for', 'frame', 'run'))
    kind = 'letter' if letter else 'plain'
    suffix = '.laletter' if letter else '.ladraft'
    first, other = (root / (name + suffix) for name in ('甲稿', '乙稿'))
    originals = {}
    for path in (first, other):
        data = json.dumps(fixture(letter, path.stem), ensure_ascii=False).encode()
        with path.open('xb') as file:
            file.write(data)
        stat = path.stat()
        originals[path] = (stat.st_ino, stat.st_mtime_ns, data)

    def active(title):
        try:
            handle = x('getactivewindow')
            if x('getwindowpid', handle) == str(process.pid) and title in x('getwindowname', handle):
                return handle
        except sp.CalledProcessError:
            pass
        return None

    def state(path, dirty=False):
        def matches():
            return active(path.name) == owner and ('•' in x('getwindowname', owner)) == dirty
        wait('active owner and modification state ' + path.name, matches)

    def start(text):
        key('ctrl+f', 'ctrl+a')
        paste(text)
        # Let the 140 ms incremental match finish before navigation.
        time.sleep(.32)

    def row(keys, last):
        key('alt+b', 'ctrl+Home')
        start('巡查')
        key(*keys, 'ctrl+Return')
        copied('巡查', select=False)
        # The three hits have identical text. Identify each by its line end.
        key('End', 'shift+Left')
        copied(last, select=False)
        state(first)

    api['window'] = None
    process = api['app'] = sp.Popen(['/usr/bin/letter-dtk-editor', str(first)], cwd=api['HOME'])
    try:
        owner = api['window'] = wait('mapped ' + kind, lambda: active(first.name))
        api['resize'](490, 680)
        run('fcitx5-remote', '-c')
        state(first)
        row(('F3',), '乙')
        row(('shift+F3',), '丙')
        row(('F3', 'F3', 'F3'), '甲')
        print('PASS find', kind, 'installed Ctrl+F, F3, Shift+F3, wrap and Ctrl+Enter', owner)

        key('alt+b', 'ctrl+End')
        paste('【未存】')
        state(first, True)
        key('shift+Left')
        start('巡查')
        key('Escape')
        copied('】', select=False)
        state(first, True)
        key('ctrl+z')
        state(first)
        copied(TEXT)
        print('PASS find', kind, 'Escape restored selection and one undo restored saved body')

        if letter:
            key('alt+d', 'End')
            start('门禁')
            key('Escape')
            # No field shortcut here: Escape itself must return to the date.
            # Qt may already select the date on ShortcutFocusReason. Collapse
            # it in the returned field before measuring Ctrl+A's visible change.
            key('End')
            time.sleep(.25)
            left, top, w, h = api['geometry']()
            # At 490 x 680 the last row is below the client midpoint
            # (DTK titlebar and the split handle are not part of the form).
            # Restrict the probe to the date text, away from the body and preview.
            box = (left+w//5, top+h*48//100, left+w*4//5, top+h*55//100)
            before = frame('find-date-before').crop(box).convert('L')
            copied(DATE)
            after = frame('find-date').crop(box).convert('L')
            delta = api['ImageChops'].difference(before, after)
            changed = sum(delta.histogram()[32:])
            print('Date selection region', box, 'changed pixels', changed, flush=True)
            require(changed > 180*api['SCALE']**2, 'date selection not visible in the narrow form')
            state(first)
            print('PASS find letter date focus and visible selection after Escape')

        # Real Fcitx input. No clipboard write can supply the query before commit.
        key('alt+b', 'ctrl+Home', 'ctrl+f')
        run('fcitx5-remote', '-o')
        try:
            run('fcitx5-remote', '-s', 'pinyin')
            wait('pinyin in query', lambda: run('fcitx5-remote', '-n') == 'pinyin')
            x('type', '--delay', 85, 'zhongguo')
            frame('find-' + kind + '-ime')
            state(first)
            key('space')
        finally:
            run('fcitx5-remote', '-c')
        copied('中国')
        key('ctrl+Return')
        copied('中国', select=False)
        state(first)
        print('PASS find', kind, 'Fcitx zhongguo commit and selected hit')

        # Different path/title, deliberately identical body. A stale query
        # must neither retarget its cursor nor reappear through query undo.
        key('ctrl+Home')
        start('门禁')
        key('ctrl+o')
        title = '打开联系函草稿' if letter else '打开草稿'
        dialog = wait('open from find', lambda: active(title))
        require(dialog != owner, 'expected a separate modal')
        time.sleep(.4)
        key('ctrl+a')
        paste(str(other))
        require(active(title) == dialog, 'chooser lost focus')
        key('Return')
        state(other)
        time.sleep(.32)
        copied(other.stem)
        key('alt+b', 'shift+Right')
        copied(TEXT[0], select=False)
        key('ctrl+Home', 'ctrl+f', 'ctrl+z', 'End')
        paste('新查询')
        copied('新查询')
        key('Escape')
        copied(TEXT)
        state(other)
        key('ctrl+w')
        require(process.wait(timeout=6) == 0, 'unclean find window exit')
        print('PASS find', kind, 'same body in a different file cleared search and query undo')
    except Exception:
        # Capture the failing control before cleanup closes its X11 window.
        frame('find-' + kind + '-failure')
        raise
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=5)
        for path, expected in originals.items():
            stat = path.lstat()
            require(not path.is_symlink() and (stat.st_ino, stat.st_mtime_ns, path.read_bytes()) == expected,
                    'find changed original ' + path.name)
