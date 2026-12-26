"""Installed DDE letter X11 acceptance. Run only in the disposable DTK desktop session.

python3 -IBu tests/linux/dtk-letter-actions.py /usr/bin/letter-dtk-editor
Reuses the baseline's X11 helpers without running its scenarios. No test hooks in the app.
"""
import hashlib
import json
import os
import re
import runpy
import subprocess as sp
import sys
import tempfile
import time
import zipfile
from datetime import date
from pathlib import Path
from xml.etree import ElementTree as ET

BIN = Path('/usr/bin/letter-dtk-editor')
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
RID = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
FIELDS = dict(subject='复查 A&B <东区>', to='合成乙组', body='请核对水表 <A1>。\n复查照明 & 门禁。',
              org='虚构甲单位', branch='模拟分部', agent='甲经办', receiver='乙接收',
              level='加急', stem='TEST/HN', seq='007', date='2024-02-29', closing='请书面反馈。',
              attachment='点位清单 A&B\n整改图 <B>')


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), 'duplicate JSON key')
    return obj


def verify_draft(path, fields):
    obj = json.loads(path.read_bytes(), object_pairs_hook=unique)
    require(set(obj) == {'format', 'version', 'fields'} and obj['format'] == 'letter-assistant.dtk.letter'
            and type(obj['version']) is int and obj['version'] == 1 and isinstance(obj['fields'], dict),
            'not a version 1 .laletter draft')
    data = obj['fields']
    require(data == fields, 'saved 13 fields differ: ' + ','.join(
        k for k in set(data) | set(fields) if data.get(k) != fields.get(k)))


def text(node):
    return ''.join(t.text or '' for t in node.iter(W + 't'))


def verify_word(path, f):
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        require(len(set(names)) == len(names) and z.testzip() is None, 'ZIP duplicate or CRC')
        required = {'[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels'}
        require(required.issubset(names), 'missing DOCX part')
        xml = {n: ET.fromstring(z.read(n)) for n in names if n.endswith(('.xml', '.rels'))}
    doc = xml['word/document.xml']
    body = doc.find(W + 'body')
    tables = body.findall(W + 'tbl')
    require(len(tables) == 1, 'expected one send/receive table')
    rows = [[text(c) for c in r.findall(W + 'tc')] for r in tables[0].findall(W + 'tr')]
    require(rows == [
        ['发文部门', f['org'] + f['branch'], '经办人', f['agent'], '签发', ''],
        ['收文部门', f['to'], '经办人', f['receiver'], '签收', '']
    ], 'wrong header table or a nonblank signature cell')
    paras = [text(p) for p in body.findall(W + 'p') if text(p)]
    number = f['stem'] + '-2024-02-' + f['seq']
    require(paras[0] == '工作联系函' and number in paras[1] and '2024.2.29' in paras[1],
            'letter title, date or number')
    require('☑' + f['level'] in re.sub(r'\s+', '', paras[1]) and paras[1].count('☑') == 1,
            'urgency not uniquely selected')
    expected = ['主题：' + f['subject'], f['to'] + '：', *f['body'].splitlines(), f['closing']]
    expected.extend(('附件：' if i == 1 else '') + str(i) + '、' + line
                    for i, line in enumerate(f['attachment'].splitlines(), 1))
    require(paras[2:2 + len(expected)] == expected, 'subject, greeting, paragraphs, escaping or attachments')
    require(''.join(paras[2 + len(expected):]) == f['org'] + f['branch'] + '2024年2月29日',
            'signature or signing date')
    footer = doc.find('.//' + W + 'footerReference')
    require(footer is not None, 'missing footer reference')
    rels = xml['word/_rels/document.xml.rels']
    matches = [r for r in rels if r.get('Id') == footer.get(RID) and r.get('Type', '').endswith('/footer')]
    require(len(matches) == 1 and matches[0].get('TargetMode') != 'External', 'invalid footer link')
    target = matches[0].attrib['Target']
    part = xml[target[1:] if target.startswith('/') else 'word/' + target]
    codes = [(t.text or '') for t in part.iter(W + 'instrText')]
    codes += [t.get(W + 'instr', '') for t in part.iter(W + 'fldSimple')]
    require(all(any(s.strip().split()[:1] == [k] for s in codes) for k in ('PAGE', 'NUMPAGES')),
            'missing PAGE or NUMPAGES field')


def desktop():
    home = Path(os.environ['HOME'])
    scale = os.environ.get('QT_SCALE_FACTOR', '')
    require(sys.argv[1:] == [str(BIN)] and BIN.is_file() and os.access(BIN, os.X_OK)
            and Path('/.dockerenv').is_file() and os.getuid() == 10001 and scale in ('1', '2')
            and re.fullmatch(r'/tmp/letter-dtk\.[\w-]+/desktop-' + scale, str(home))
            and home.resolve(strict=True) == home and os.environ.get('QT_QPA_PLATFORM') == 'xcb'
            and re.fullmatch(r':[0-9]+', os.environ.get('DISPLAY', ''))
            and Path('/evidence').is_dir(), 'requires installed editor in a private hosted DTK X11 session')
    # run_path returns a copy. Bind live process, display and window in the helpers' own namespace.
    api = runpy.run_path(str(Path(__file__).with_name('dtk-desktop.py')))['wait_for'].__globals__
    api['dpy'] = api['display'].Display()
    try:
        api['run']('fcitx5-remote', '-c')
        work = Path(tempfile.mkdtemp(prefix='letter-', dir=home))
        exercise(api, work)
        runpy.run_path(str(Path(__file__).with_name('dtk-find-actions.py')))['exercise'](api)
    except Exception:
        api['frame']('letter-failure')
        raise
    finally:
        api['dpy'].close()
        app = api.get('app')
        if app and app.poll() is None:
            app.terminate()
            app.wait(timeout=5)


def exercise(api, work):
    x, key, paste, copied, wait, frame = (api[k] for k in ('x', 'key', 'paste', 'copied', 'wait_for', 'frame'))
    legacy = work / 'original.ladraft'
    draft, revision, copy = (work / (n + '.laletter') for n in ('initial', 'modified', 'roundtrip'))
    word = work / 'output.docx'
    protected = {}
    scale = api['SCALE']

    def fingerprint(path):
        info = path.lstat()
        require(path.is_file() and not path.is_symlink(), 'non-regular output ' + path.name)
        return info.st_dev, info.st_ino, info.st_mtime_ns, path.read_bytes()

    def unchanged():
        require(set(work.iterdir()) == set(protected), 'unexpected file or staging residue')
        for path, original in protected.items():
            require(fingerprint(path) == original, 'changed original ' + path.name)

    def active(title='', other=False):
        try:
            wid = x('getactivewindow')
            if other and wid == api.get('window'):
                return None
            if title in x('getwindowname', wid) and x('getwindowpid', wid) == str(api['app'].pid):
                return wid
        except sp.CalledProcessError:
            return None

    def focus(title):
        api['window'] = wait(title, lambda: active(title, True))
        api['resize'](1160, 700)

    def launch(*args):
        api['app'] = sp.Popen([str(BIN), *args], cwd=api['HOME'])
        api['window'] = None

    def close():
        key('ctrl+w')
        require(api['app'].wait(timeout=6) == 0, 'editor did not exit cleanly')
        unchanged()

    def modal(shortcut, title, path, mode='save'):
        key(shortcut)
        dialog = wait(title, lambda: active(title, True))
        time.sleep(.4)
        key('ctrl+a')
        paste(str(path))
        copied(str(path))
        require(active() == dialog, 'dialog lost focus')
        if mode == 'cancel':
            frame('letter-cancel-' + path.suffix[1:])
            key('Escape')
        else:
            key('Return')
            if mode == 'exists':
                wait('file already exists warning', lambda: active('联系函已保留', True))
                frame('letter-protected-' + path.suffix[1:])
                key('Escape')
        wait('editor focus restored', lambda: active() == api['window'])
        if mode == 'save':
            wait('new file ' + path.name, lambda: path.is_file() and path.stat().st_size > 0)
            protected[path] = fingerprint(path)
        unchanged()

    def finish_open(dialog, title, cancel):
        require(active(title, True) == dialog, 'open dialog lost focus')
        if not cancel:
            key('Return')
            return
        # QCompleter can consume the first Escape on a matching file. Only
        # cancel again if the original modal still owns focus in this process.
        key('Escape')
        if active(title, True) == dialog:
            print('Open dialog still focused after Escape:', title, dialog)
            key('Escape')
        wait('open dialog cancelled: ' + title, lambda: active() == api['window'])

    def unsaved(shortcut):
        key(shortcut)
        wait('unsaved letter', lambda: active('联系函尚未保存', True))
        key('Escape')
        wait('cancelled close', lambda: active() == api['window'])
        unchanged()

    def replace(value):
        key('ctrl+a')
        paste(value)
        copied(value)

    def fields(values, fill=False):
        # First paste deliberately has no shortcut: the initial focus must be subject.
        if not fill:
            key('alt+t')
        for i, (name, value) in enumerate(values.items()):
            if i:
                key('Tab')
            if name == 'level':
                if fill:
                    key('Home', 'Down')
                continue  # the combo value is checked in the reopened draft and DOCX
            if fill:
                if name == 'stem':
                    copied('LH')
                elif name == 'date':
                    copied(today)
                if name in ('subject', 'to', 'org'):
                    key('End')  # no selection: a prefilled recipient or sender must fail
                    paste(value)
                    copied(value)
                else:
                    replace(value)
            else:
                copied(value)

    def preview():
        left, top, w, h = api['geometry']()
        area = left + w * 47 // 100, top + h // 6, left + w * 95 // 100, top + h * 9 // 10
        def sample(label=None):
            return frame(label).crop(area).convert('L')
        key('alt+t')
        time.sleep(.5)
        original = sample('letter-preview')
        require(original.getextrema()[0] < 180, 'no preview ink')
        def changed():
            diff = api['ImageChops'].difference(sample(), original)
            return sum(diff.histogram()[65:]) > 40 * scale**2
        key('ctrl+a')
        paste('合成现场未完事项跟踪与反馈')
        wait('subject repaint in document pane', changed)
        sample('letter-repaint')
        replace(FIELDS['subject'])
        wait('original preview restored', lambda: sample().tobytes() == original.tobytes())
        key('ctrl+shift+p')
        wait('preview hidden', changed)
        frame('letter-hidden')
        key('ctrl+shift+p')
        wait('preview visible again', lambda: sample().tobytes() == original.tobytes())
        return area, original.tobytes()

    print('Installed editor SHA256', hashlib.sha256(BIN.read_bytes()).hexdigest(),
          'arch', os.uname().machine, 'scale', scale)
    launch()
    api['map_window']()
    old = api['window']
    key('alt+t')
    paste('合成保留草稿')
    key('alt+b')
    paste('此处不应随联系函改变。')
    modal('ctrl+s', '另存草稿', legacy)
    today = date.today().isoformat()
    key('ctrl+shift+n')
    focus('新工作联系函')
    frame('letter-empty')
    fields(FIELDS, fill=True)
    area, pixels = preview()
    # A real shortcut must return to the correct control with the same
    # selection. Never infer focus from the title or the label alone.
    key('alt+b', 'ctrl+End', 'shift+Left')
    copied(FIELDS['body'][-1], select=False)
    key('F6')
    frame('letter-key-preview')
    api['clipboard']('只读预览')
    key('ctrl+c')
    require(api['run']('xclip', '-selection', 'clipboard', '-out') == '只读预览',
            'F6 left the active selection in an editable field')
    key('shift+F6')
    copied(FIELDS['body'][-1], select=False)
    before_menu = frame(None)
    key('F10')
    def popup_visible():
        delta = api['ImageChops'].difference(before_menu, frame(None)).convert('L')
        return sum(delta.histogram()[32:]) > 2000 * scale**2
    wait('F10 popup became visible', popup_visible)
    frame('letter-key-menu')
    key('Escape')
    wait('menu dismissed', lambda: active() == api['window'] and not popup_visible())
    copied(FIELDS['body'][-1], select=False)
    key('alt+t')
    wait('same A4 after keyboard navigation',
         lambda: frame(None).crop(area).convert('L').tobytes() == pixels)
    print('PASS installed F6 and menu dismissal retained the selected character and A4')
    for shortcut, name in [('alt+r', 'to'), ('alt+g', 'org'), ('alt+s', 'seq'), ('alt+d', 'date')]:
        key(shortcut)
        copied(FIELDS[name])
    modal('ctrl+s', '另存联系函草稿', work / 'cancel.laletter', 'cancel')
    unsaved('ctrl+n')
    modal('ctrl+shift+s', '另存联系函草稿', draft)
    verify_draft(draft, FIELDS)
    wait('draft title', lambda: active(draft.name))
    # Real application shortcut routing, including when the read-only
    # preview is focused. Use only the disposable X server's clipboard.
    key('alt+b', 'ctrl+End', 'shift+Left', 'F6')
    api['clipboard']('不可写入预览')
    key('ctrl+shift+v', 'F6')
    copied(FIELDS['body'][-1], select=False)
    for field, keys in [('body', ('alt+b',)), ('attachment', ('alt+d', 'Tab', 'Tab'))]:
        key(*keys)
        copied(FIELDS[field])
        marker = '样例第一行\n样例第二行'
        api['clipboard'](marker)
        key('ctrl+shift+v')
        copied(marker)
        key('ctrl+z')
        copied(FIELDS[field])
        wait('plain paste undo checkpoint', lambda: '•' not in x('getwindowname', api['window']))
    fields(FIELDS)
    unchanged()
    print('PASS installed plain paste and undo for body and attachments with preview read-only')
    modal('ctrl+s', '另存联系函草稿', draft, 'exists')
    revised = dict(FIELDS, body=FIELDS['body'] + '\n补充查验第三项。')
    key('alt+b')
    copied(FIELDS['body'])
    replace(revised['body'])
    modal('ctrl+e', '导出 Word', work / 'cancel.docx', 'cancel')
    modal('ctrl+e', '导出 Word', word)
    verify_word(word, revised)
    unsaved('ctrl+w')  # even a successful export cannot clear dirty state
    modal('ctrl+e', '导出 Word', word, 'exists')
    modal('ctrl+s', '另存联系函草稿', revision)
    verify_draft(revision, revised)
    frame('letter-exported')
    key('ctrl+w')
    wait('legacy editor retained', lambda: active(legacy.name) == old)
    api['window'] = old  # The just-closed letter is no longer the dialog owner.
    key('alt+t')
    copied('合成保留草稿')
    key('alt+b')
    copied('此处不应随联系函改变。')
    # Ctrl+O from a dirty .ladraft: cancel once, then open an independent
    # .laletter. The original selection, undo checkpoint and bytes survive.
    key('ctrl+End')
    paste('【未存】')
    key('shift+Left')
    copied('】', select=False)
    for cancel in (True, False):
        key('ctrl+o')
        dialog = wait('mixed draft chooser', lambda: active('打开草稿', True))
        time.sleep(.4)
        key('ctrl+a')
        paste(str(draft))
        copied(str(draft))
        finish_open(dialog, '打开草稿', cancel)
        if not cancel:
            focus(draft.name)
            require(api['window'] != old, 'original draft window was replaced')
            fields(FIELDS)
            frame('letter-independent')
            key('ctrl+w')
            api['window'] = old
        wait('return to modified original', lambda: active(legacy.name) == old)
        copied('】', select=False)
        require('•' in x('getwindowname', old), 'original lost unsaved marker')
        unchanged()
    key('ctrl+z')
    copied('此处不应随联系函改变。')
    require('•' not in x('getwindowname', old), 'undo did not reach the original checkpoint')
    print('PASS installed Ctrl+O cancellation and independent letter preserved draft selection, undo and files')
    close()
    print('PASS separate legacy window; cancellations, originals, escaped DOCX and dirty state')
    launch(str(revision))
    focus(revision.name)
    fields(revised)
    frame('letter-restarted')
    letter_id = api['window']
    key('alt+b', 'ctrl+End')
    paste('【不应串稿】')
    key('shift+Left')
    copied('】', select=False)
    for cancel in (True, False):
        key('ctrl+o')
        dialog = wait('mixed letter chooser', lambda: active('打开联系函草稿', True))
        time.sleep(.4)
        key('ctrl+a')
        paste(str(legacy))
        copied(str(legacy))
        finish_open(dialog, '打开联系函草稿', cancel)
        if not cancel:
            focus(legacy.name)
            require(api['window'] != letter_id, 'letter replaced by plain draft')
            key('alt+t')
            copied('合成保留草稿')
            key('alt+b')
            copied('此处不应随联系函改变。')
            frame('letter-plain-independent')
            key('ctrl+w')
            api['window'] = letter_id
        wait('return to modified letter', lambda: active(revision.name) == letter_id)
        copied('】', select=False)
        require('•' in x('getwindowname', letter_id), 'letter lost unsaved marker')
        unchanged()
    key('ctrl+z')
    copied(revised['body'])
    wait('undo to saved letter', lambda: '•' not in x('getwindowname', letter_id))
    fields(revised)
    print('PASS independent plain draft from letter, cancel, selection, undo and original bytes')
    modal('ctrl+shift+s', '另存联系函草稿', copy)
    verify_draft(copy, revised)
    modal('ctrl+o', '打开联系函草稿', draft, 'open')
    wait('opened original', lambda: active(draft.name))
    fields(FIELDS)
    key('alt+t')
    api['resize'](1160, 700)
    wait('restored original preview', lambda: frame(None).crop(area).convert('L').tobytes() == pixels)
    frame('letter-reopened')
    close()
    print('PASS new process and in-window reopen; all fields, preview and original bytes preserved')
    launch('--letter')
    focus('新工作联系函')
    frame('letter-standalone')
    key('ctrl+e')
    wait('blank letter export blocked', lambda: active('联系函已保留', True))
    frame('letter-blank-blocked')
    key('Escape')
    wait('blank draft retained', lambda: active('新工作联系函') == api['window'])
    close()
    print('PASS standalone letter launch and clean exit')
    opener = runpy.run_path(str(Path(__file__).with_name('dtk-open-with.py')))
    opener['exercise'](api, legacy, draft, revision, FIELDS['body'], revised['body'])
    unchanged()


if __name__ == '__main__':
    desktop()
