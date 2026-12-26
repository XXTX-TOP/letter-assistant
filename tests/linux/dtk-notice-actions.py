"""Extra checks for the installed DTK editor. Run only in the hosted X11 test session."""
import json
import os
from pathlib import Path
import re
import runpy
import subprocess as sp
import tempfile
import time
import xml.etree.ElementTree as ET
from zipfile import ZipFile


def require(ok, reason):
    if not ok:
        raise AssertionError(reason)


def entry_points(screen, bounds, scale):
    """Locate two paired rows of text above the status line inside the editor pane."""
    x, y, w, h = bounds
    require((w, h) == (490*scale, 680*scale), 'wrong narrow client geometry')
    require(x >= 0 and y >= 0 and x+w <= screen.width and y+h <= screen.height,
            'narrow client clipped')
    gray = screen.convert('L')
    ink = gray.load()
    # The two columns begin and end together. Ignore borders, a single-line
    # status and any body/preview placeholder visible in just one column.
    rows = []
    for j in range(y+135*scale, y+h-18*scale):
        row = []
        for left in (x, x+w//2):
            pixels = [i for i in range(left+6*scale, left+w//2-6*scale) if ink[i, j] < 124]
            if not (4*scale <= len(pixels) and 18*scale < pixels[-1]-pixels[0] < 180*scale):
                break
            row.append((pixels[0], pixels[-1]))
        if len(row) == 2:
            if not rows or j-rows[-1][-1][0] > 3*scale:
                rows.append([])
            rows[-1].append((j, row))
    hits = []
    for band in rows:
        if not 6*scale <= len(band) <= 28*scale:
            continue
        centers = []
        for column in (0, 1):
            start = min(r[column][0] for _, r in band)
            end = max(r[column][1] for _, r in band)
            centers.append(((start+end)//2, (band[0][0]+band[-1][0])//2))
        hits.append(centers)
    require(len(hits) == 2, f'expected four visible launcher labels, found {hits}')
    return hits[0]+hits[1]


def original(path):
    require(path.is_file() and not path.is_symlink(), 'unexpected file type')
    stat = path.stat()
    return stat.st_ino, stat.st_mtime_ns, path.read_bytes()


def native(path, version, expected):
    doc = json.loads(path.read_bytes())
    require(doc == {'format': 'letter-assistant.dtk.notice', 'version': version, 'fields': expected},
            'wrong saved document ' + path.name)


def old_announcement():
    # Reuse the synthetic project-editor.js save() fixture from N3. Never
    # substitute a locally manufactured native draft when N3 is missing.
    header = Path(__file__).with_name('dtk-notice-v1.h').read_text(encoding='utf-8')
    entries = re.findall(r'R"old\((\{.*\})\)old"', header)
    raw, = [e for e in entries if json.loads(e)['kind'] == '公告']
    doc = json.loads(raw)
    require(doc['embed'] is False and len(doc) == 47, 'legacy fixture changed')
    return raw.encode(), doc


def check_word(path, fields):
    with ZipFile(path) as package:
        require(package.testzip() is None, 'Word archive damaged')
        xml = ET.fromstring(package.read('word/document.xml'))
    w = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    lines = [''.join(t.text or '' for t in p.iter(w+'t')) for p in xml.iter(w+'p')]
    yy, mm, dd = map(int, fields['date'].split('-'))
    require(lines == [fields['topic'], fields['to']+'：', *fields['body'].splitlines(),
                      fields['issuer'], f'{yy}年{mm}月{dd}日'], 'wrong reopened Word content')


def isolated(home, scale):
    require(Path('/.dockerenv').is_file() and os.getuid() == 10001 and scale in (1, 2)
            and Path('/evidence').is_dir() and os.environ.get('QT_SCALE_FACTOR') == str(scale)
            and os.environ.get('QT_QPA_PLATFORM') == 'xcb' and os.environ.get('QT_IM_MODULE') == 'fcitx'
            and re.fullmatch(r':[0-9]+', os.environ.get('DISPLAY', ''))
            and home == Path(os.environ['HOME']) == home.resolve(strict=True)
            and re.fullmatch(r'/tmp/letter-dtk\.[\w-]+/desktop-' + str(scale), str(home)),
            'requires the isolated installed X11 test session')


def exercise(api):
    home, scale = api['HOME'], api['SCALE']
    isolated(home, scale)
    previous, handle = api.get('app'), api.get('window')
    require(previous is None or previous.poll() is not None, 'another editor is still running')
    # Let the installer also prove that purge preserves all these files.
    # The entire test home is destroyed with the disposable container.
    root = Path(tempfile.mkdtemp(prefix='notices-', dir=home))
    app = api['app'] = sp.Popen(['/usr/bin/letter-dtk-editor'], cwd=home)
    try:
        check(api, root)
    except Exception:
        api['frame']('notice-failure')
        raise
    finally:
        if app.poll() is None:
            app.terminate()
            app.wait(timeout=5)
        api['app'], api['window'] = previous, handle


def check(api, root):
    key, copied, paste, x, wait, frame, run = (api[name] for name in
        ('key', 'copied', 'paste', 'x', 'wait_for', 'frame', 'run'))
    app = api['app']
    kept = {}

    def active(title='', dirty=None):
        try:
            wid = x('getactivewindow')
            if x('getwindowpid', wid) == str(app.pid):
                name = x('getwindowname', wid)
                if title in name and (dirty is None or dirty == ('•' in name)):
                    return wid
        except sp.CalledProcessError:
            pass
        return None

    def state(title='', dirty=None):
        wait('window ' + title, lambda: active(title, dirty) == api['window'])
        for p, data in kept.items():
            require(original(p) == data, 'file changed ' + p.name)

    def modal(title):
        wid = wait(title, lambda: active(title))
        require(wid != api['window'], 'expected separate dialog ' + title)
        return wid

    def choose(shortcut, title, path, *, cancel=False, protect=''):
        key(shortcut)
        dialog = modal(title)
        time.sleep(.4)
        key('ctrl+a')
        paste(str(path))
        copied(str(path))
        require(active() == dialog, 'path dialog lost focus')
        if cancel:
            key('Escape')
            time.sleep(.25)
            if active(title) == dialog:
                key('Escape')
        else:
            key('Return')
        if protect:
            modal(protect+'尚未保存')
            frame('notice-unsaved')
            key('Escape')
        state()
        if shortcut != 'ctrl+o':
            if cancel:
                require(not path.exists(), 'cancelled save wrote a file')
            else:
                wait(path.name, lambda: path.is_file() and path.stat().st_size)
                kept[path] = original(path)

    def cancel_close():
        key('ctrl+w')
        modal('公告尚未保存')
        frame('notice-cancel-close')
        key('Escape')

    def enter(index, kind):
        state('新草稿', False)
        time.sleep(.25)
        points = entry_points(frame('notice-home' if not index else None),
                              api['geometry'](), api['SCALE'])
        x('mousemove', *points[index], 'click', 1)
        child = wait('click ' + kind, lambda: active('新'+kind, False))
        require(child != main, 'editor replaced main window')
        api['window'] = child
        api['resize'](490, 680)
        state('新'+kind, False)
        print('PASS narrow visible entry', kind, points[index], main, child, flush=True)

    def close():
        key('ctrl+w')
        api['window'] = main
        state('新草稿', False)

    run('fcitx5-remote', '-c')
    main = api['window'] = wait('fresh editor', lambda: active('新草稿', False))
    api['resize'](490, 680)
    enter(0, '工作联系函')
    close()
    enter(1, '对外通知')
    first = root / '通知 甲.lanotice'
    values = ['设备检查', '各位住户', '请留意现场安排。', '合成服务中心', '2026-01-08']
    for i, value in enumerate(values):
        if i:
            key('Tab')
        key('ctrl+a')
        paste(value)
    choose('ctrl+s', '另存对外通知草稿', first)
    state(first.name, False)
    native(first, 1, dict(zip(('topic', 'to', 'body', 'issuer', 'date'), values)))
    close()
    enter(2, '公告')
    choose('ctrl+o', '打开草稿', first)
    state(first.name+' · 对外通知', False)
    copied(values[0])
    close()
    enter(3, '温馨提示')
    paste('雨天出行温馨提示')
    key('Tab', 'Tab')
    paste('原段')
    key('ctrl+End')
    run('fcitx5-remote', '-o')
    try:
        run('fcitx5-remote', '-s', 'pinyin')
        wait('pinyin', lambda: run('fcitx5-remote', '-n') == 'pinyin')
        x('type', '--delay', 85, 'zhongguo')
        frame('notice-preedit')
        key('space')
    finally:
        run('fcitx5-remote', '-c')
    copied('原段中国')
    choose('ctrl+o', '打开草稿', first, protect='温馨提示')
    state('新温馨提示', True)
    copied('原段中国')
    key('ctrl+z')
    copied('原段')
    choose('ctrl+s', '另存温馨提示草稿', root / '取消.lanotice', cancel=True)
    state('新温馨提示', True)
    copied('原段')
    reminder = root / '提示.lanotice'
    choose('ctrl+s', '另存温馨提示草稿', reminder)
    state(reminder.name, False)
    fields = json.loads(reminder.read_bytes())['fields']
    require(re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', fields['date']), 'missing reminder date')
    native(reminder, 2, dict(kind='温馨提示', topic='雨天出行温馨提示', to='', body='原段',
                             issuer='', date=fields['date']))
    print('PASS installed N1/N2 type switch, pinyin, cancel open, undo and cancel save', flush=True)
    legacy_copy(root, key, copied, paste, choose, state, frame, kept, reminder, fields, cancel_close)
    close()
    key('ctrl+w')
    require(app.wait(timeout=6) == 0, 'unclean editor exit')
    require(set(root.iterdir()) == set(kept), 'unrequested files created in test directory')
    for p, data in kept.items():
        require(original(p) == data, 'file changed after close ' + p.name)


def legacy_copy(root, key, copied, paste, choose, state, frame, kept, reminder, fields, cancel_close):
    raw, source = old_announcement()
    old = root / '公告 原件.草稿.json'
    bad = root / '公告 含图.草稿.json'
    invalid = json.dumps(dict(source, images=['fixture']), ensure_ascii=False).encode()
    for path, data in ((old, raw), (bad, invalid)):
        with path.open('xb') as f:
            f.write(data)
        kept[path] = original(path)
    choose('ctrl+o', '打开草稿', bad)
    state(reminder.name+' · 温馨提示', False)
    copied(fields['body'])
    frame('notice-unsupported')
    choose('ctrl+o', '打开草稿', old)
    state('旧稿副本 · 公告', True)
    copied(source['title'])
    # The untouched imported copy is already unsaved. Cancel retains the title.
    # No implicit save or overwrite may occur.
    cancel_close()
    state('旧稿副本 · 公告', True)
    copied(source['title'])
    key('Tab', 'Tab')
    copied(source['body'])
    key('ctrl+End')
    paste('请留意指引。')
    expected = dict(kind='公告', topic=source['title'], to=source['to'], issuer=source['issuer'],
                    date=source['date'], body=source['body']+'请留意指引。',
                    workbench=dict(branding=source['branding'], embed=source['embed']))
    saved = root / '从旧公告另存.lanotice'
    choose('ctrl+s', '另存公告草稿', saved)
    state(saved.name+' · 公告', False)
    native(saved, 3, expected)
    choose('ctrl+o', '打开草稿', reminder)
    state(reminder.name+' · 温馨提示', False)
    copied(fields['topic'])
    choose('ctrl+o', '打开草稿', saved)
    state(saved.name+' · 公告', False)
    key('ctrl+z')
    state(saved.name+' · 公告', False)
    for index, name in enumerate(('topic', 'to', 'body', 'issuer', 'date')):
        if index:
            key('Tab')
        copied(expected[name])
    time.sleep(.2)
    frame('notice-reopened')
    output = root / '复核公告.docx'
    choose('ctrl+e', '导出公告 Word', output)
    state(saved.name+' · 公告', False)
    check_word(output, expected)
    print('PASS installed N3 reject images, cancel close, copy, change type, reopen and export', flush=True)


if __name__ == '__main__':
    # The existing disposable installed-session launcher sets these. Check
    # before importing Xlib or connecting to a display. No session creation.
    isolated(Path(os.environ['HOME']), int(os.environ.get('QT_SCALE_FACTOR', '0')))
    helpers = runpy.run_path(str(Path(__file__).with_name('dtk-desktop.py')))
    context = helpers['wait_for'].__globals__
    context['dpy'] = context['display'].Display()
    try:
        exercise(context)
    finally:
        context['dpy'].close()
