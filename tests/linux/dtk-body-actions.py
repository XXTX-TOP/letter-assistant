"""Extra Fcitx case for the private X11 desktop, after reopening vm-revision.ladraft."""


def exercise(api):
    key, copied, x = api['key'], api['copied'], api['x']
    run, wait = api['run'], api['wait_for']
    window = api['window']
    path = api['HOME'] / 'vm-revision.ladraft'
    original = path.read_bytes()
    saved = api['json'].loads(original)
    title, body = saved['title'], saved['body']
    caption = x('getwindowname', window)
    if path.name not in caption or '•' in caption or x('getactivewindow') != window:
        raise AssertionError('expected the reopened, clean revision in the foreground')

    def verify(text):
        key('alt+b')
        copied(text)
        api['click'](.75, .55)
        copied(text)
        # Ctrl+Home can scroll a read-only view without dropping Ctrl+A.
        # Click a different blank point to avoid a double-click selection.
        api['click'](.75, .68)

    # Insert once into the final paragraph. Each flank occupies three cursor
    # stops, four Unicode code points and five UTF-16 units. Never normalize it.
    head, last = body.rsplit('\n', 1)
    left, old, right = '🙂e\u0301左', '待核', '右e\u0301🙂'
    prefix, suffix = head + '\n' + left, right + last
    staged = prefix + old + suffix
    key('alt+b', 'ctrl+End', 'Home')
    api['paste'](left + old + right)
    wait('fixture marked modified', lambda: '•' in x('getwindowname', window))
    verify(staged)

    # Same right-pane bounds as dtk-desktop.py, away from the candidate popup.
    px, py, w, h = api['geometry']()
    box = (px + 57 * w // 100, py + h // 10, px + 97 * w // 100, py + 9 * h // 10)

    def preview():
        return api['frame'](None).crop(box)

    def compose(cancel):
        # Select backwards on cancel, forwards on commit. Check the actual
        # selection before involving Fcitx so a cursor bug cannot pass as IME.
        moves = ['Right'] * 5 + ['shift+Left'] * 2 if cancel else ['Right'] * 3 + ['shift+Right'] * 2
        key('alt+b', 'ctrl+End', 'Home', *moves)
        copied(old, select=False)
        stage = 'cancel' if cancel else 'replace'
        before = api['frame']('body-' + stage + '-before').crop(box)

        def changed():
            return api['ImageChops'].difference(preview(), before).getbbox()

        run('fcitx5-remote', '-o')
        try:
            run('fcitx5-remote', '-s', 'pinyin')
            wait('body pinyin', lambda: run('fcitx5-remote', '-n') == 'pinyin')
            x('type', '--delay', '85', 'zhongguo')
            api['time'].sleep(.25)
            pending = api['frame']('body-' + stage + '-pending').crop(box)
            diff = api['ImageChops'].difference(pending, before).getbbox()
            if diff:
                raise AssertionError(f'uncommitted body selection changed the preview: {box} {diff}')
            key('Escape' if cancel else 'space')
            if cancel:
                if changed():
                    raise AssertionError('cancel changed the preview')
            else:
                wait('body selection commit repaints before next key', changed)
            api['frame']('body-' + stage + '-after')
        finally:
            run('fcitx5-remote', '-c')

    compose(cancel=True)
    copied(old, select=False)
    verify(staged)
    print('PASS Fcitx body cancel preserves selection, emoji, combining marks and preview')

    compose(cancel=False)
    verify(prefix + '中国' + suffix)
    key('alt+b', 'ctrl+z')
    verify(staged)
    print('PASS Fcitx middle replacement and one undo preserve both flanks and preview')

    # The only other undo record must be the synthetic paste, never the cancel.
    key('alt+b', 'ctrl+z')
    wait('undo back to saved revision', lambda: x('getwindowname', window) == caption)
    key('alt+t')
    copied(title)
    verify(body)
    if path.read_bytes() != original or x('getwindowname', window) != caption:
        raise AssertionError('body exercise altered the saved revision or left pending changes')
    print('PASS original revision title, body, preview, clean state and saved bytes restored')
