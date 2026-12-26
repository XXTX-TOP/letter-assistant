"""In the existing isolated X11 driver, before the other actions on vm-revision."""
def exercise(api):
    key, x, wait = api['key'], api['x'], api['wait_for']
    run, window, scale = api['run'], api['window'], api['SCALE']
    path = api['HOME'] / 'vm-revision.ladraft'
    original = path.read_bytes()
    draft = api['json'].loads(original)
    clean = x('getwindowname', window)
    if path.name not in clean or '•' in clean or x('getactivewindow') != window:
        raise AssertionError('start with the clean reopened revision')
    left, top, width, height = api['geometry']()
    if width != 1080 * scale:
        raise AssertionError('the wide preview must be open')
    # The fixture fits on the left even when the document spans the window.
    # Observe the actual right-hand ink so an ignored toggle cannot pass.
    box = (left + width * 57 // 100, top + height // 10,
           left + width * 97 // 100, top + height * 9 // 10)

    def visible():
        return api['frame'](None).crop(box).convert('L').getextrema()[0] < 130

    def unchanged():
        if x('getactivewindow') != window or x('getwindowname', window) != clean:
            raise AssertionError('preview toggle moved focus or committed a partial syllable')

    for field, focus, end in [('body', 'alt+b', 'ctrl+End'), ('title', 'alt+t', 'End')]:
        key(focus, end)
        wait('visible preview before composition', visible)
        run('fcitx5-remote', '-o')
        try:
            run('fcitx5-remote', '-s', 'pinyin')
            wait('pinyin for ' + field, lambda: run('fcitx5-remote', '-n') == 'pinyin')
            for syllable, shown in [('zhong', False), ('guo', True)]:
                x('type', '--delay', 85, syllable)
                unchanged()
                x('mousemove', '--window', window, 170 * scale, 25 * scale, 'click', 1)
                wait(field + ' preview toggle during pinyin', lambda: visible() == shown)
                unchanged()
                api['frame'](f'compose-{field}-{syllable}')
            key('space')
            wait('combined commit in ' + field, lambda: '•' in x('getwindowname', window))
        finally:
            run('fcitx5-remote', '-c')
        # No refocusing: both syllables must have stayed in one composition.
        api['frame'](f'compose-{field}-commit')
        api['copied'](draft[field] + '中国')
        key('ctrl+z')
        api['copied'](draft[field])
        unchanged()
        if path.read_bytes() != original:
            raise AssertionError('preview toggle wrote a draft')
        print('PASS preview toggle inside one Fcitx composition, retained', field)
