"""Run on the disposable Windows VM after CoreTest, installation and --self-check.

python tests/windows-docx-gui.py
Output: one JSON line per case and a timing report in ui-proof.
No global input, screen capture, window enumeration outside our thread or Office.
"""
import base64
import ctypes as C
from ctypes import wintypes as W
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from xml.etree import ElementTree as ET
from zipfile import ZipFile

CLOCK = time.perf_counter_ns
POLL = 0.01
MODE = '--self-check-docx'
SAMPLES = Path(__file__).resolve().parents[1] / 'dist/windows-native'


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fixtures():
    # All drafts and the independent PDF page count come from this native build.
    from pypdf import PdfReader
    letter = json.loads((SAMPLES / 'letter.json').read_bytes())
    require(letter['seq'] == '012' and letter['subject'] == '关于示例花园公共设施检查的函'
            and not letter.get('blocks'), 'Expected CoreTest letter')
    notice = json.loads((SAMPLES / 'dispatch-photos.json').read_bytes())
    require(notice['kind'] == '印发通知' and notice['title'] == '实施细则'
            and [b['caption'] for b in notice['blocks']] == ['甲图', '乙图', '丙图', '丁图复核'],
            'Expected CoreTest dispatch photos')
    with_photos = json.loads((SAMPLES / 'letter-photos.json').read_bytes())
    require(with_photos['subject'] == letter['subject'] and with_photos['seq'] == letter['seq']
            and [b['caption'] for b in with_photos['blocks']] == ['甲图', '乙图', '丙图', '丁图复核']
            and all(len(b['pics']) == 1 for b in with_photos['blocks']), 'Wrong illustrated letter')
    pages = len(PdfReader(SAMPLES / 'letter-photos.pdf', strict=True).pages)
    require(pages >= 2, 'Expected a multipage illustrated letter')
    notice['blocks'] = [notice['blocks'][0], notice['blocks'][2]]
    return [('letter', letter, 1), ('dispatch', notice, 3), ('letter-photos', with_photos, pages)]


def reopen(path):
    # The writer atomically publishes the finished ZIP. Only a missing or
    # still locked destination can be transient. Never accept a broken ZIP.
    try:
        with ZipFile(path) as z:
            return ET.fromstring(z.read('word/document.xml'))
    except (FileNotFoundError, PermissionError):
        return None


def verify(path, draft, root):
    with ZipFile(path) as z:
        require(not z.testzip(), 'ZIP CRC mismatch')
        require(len(z.namelist()) == len(set(z.namelist())), 'Duplicate DOCX parts')
        for name in z.namelist():
            if name.endswith(('.xml', '.rels')):
                ET.fromstring(z.read(name))
        links = {e.get('Id'): e.get('Target') for e in ET.fromstring(z.read('word/_rels/document.xml.rels'))}
        paras = root.findall('.//{*}p')
        text = ''.join(root.itertext())
        positions = [i for i, p in enumerate(paras) if p.find('.//{*}inline') is not None]
        breaks = [i for i, p in enumerate(paras) if p.find('{*}pPr/{*}pageBreakBefore') is not None]
        blocks = draft.get('blocks', [])
        is_notice = draft.get('kind') == '印发通知'
        logo = 0 if is_notice else 1
        require(len(positions) == len(root.findall('.//{*}blip')) == len(blocks)+logo, 'Unexpected image count')
        require(breaks == (positions if is_notice else []), 'Unexpected explicit page breaks')
        if is_notice:
            require(all(s in text for s in ('甲发〔2026〕12号', '实施细则', '合成测试。')), 'Wrong notice')
        else:
            require(all(s in text for s in ('BFWY/HN-2026-10-012', draft['subject'], '复核并提供记录')), 'Wrong letter')
        for i, pos in enumerate(positions):
            p = paras[pos]
            rid = p.find('.//{*}blip').get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
            image = z.read('word/' + links[rid])
            if i < logo:
                with ZipFile(SAMPLES / 'letter.docx') as sample:
                    require(image == sample.read('word/' + links[rid]), 'Letter logo mismatch')
                continue
            block = blocks[i-logo]
            pic = block['pics'][0]
            require(image == base64.b64decode(pic['url'].split(',', 1)[1], validate=True), 'Original image mismatch')
            require(p.find('{*}pPr/{*}keepNext') is not None, 'Photo detached from caption')
            label = ''.join(''.join(paras[pos + 1].itertext()).split())
            expected = (f'附图{i+1}' if is_notice else '') + block['caption']
            require(label == expected, 'Caption order mismatch')
        return len(positions)


def filename_edit(chain):
    """Identify the filename control, never a search box or address bar."""
    if not chain or chain[0][0] != 'edit':
        return False
    # Old Common Dialog: edt1 or a child of cmb13. Vista Shell save dialog:
    # a DirectUI FileNameControlHost; combo and its host both have ID zero.
    if chain[0][1] == 1152 or any(kind in ('combobox', 'comboboxex32') and key == 1148
                                   for kind, key in chain[1:]):
        return True
    return chain == [('edit', 1001), ('combobox', 0), ('floatnotifysink', 0),
                     ('directuihwnd', 0), ('duiviewwndclassname', 0)]


def check_filename_edit():
    shell = [('edit', 1001), ('combobox', 0), ('floatnotifysink', 0),
             ('directuihwnd', 0), ('duiviewwndclassname', 0)]
    require(filename_edit(shell) and filename_edit([('edit', 1152)])
            and filename_edit([('edit', 1001), ('combobox', 1148)]), 'Missing file dialog type')
    for chain in ([], shell[:2], shell[:-1], shell[:2]+[('searcheditboxwrapperclass', 0)],
                  shell[:2]+[('address band root', 0)], [('edit', 1001), ('search box', 0)]):
        require(not filename_edit(chain), 'Ambiguous control accepted as a filename')


class Editor:
    """Inspect this instance only, including its Shell-owned UI threads. Dialog controls must belong to the same PID."""
    def __init__(self, exe, folder):
        import _winapi as api
        self.api = api
        self.profile = folder / 'ui-proof'
        self.user = C.WinDLL('user32', use_last_error=True)
        self.callback = C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)
        hwnd, uint, boolean = W.HWND, W.UINT, W.BOOL
        for name, result, args in [
            ('GetWindowThreadProcessId', W.DWORD, [hwnd, C.POINTER(W.DWORD)]),
            ('EnumWindows', boolean, [self.callback, W.LPARAM]),
            ('EnumChildWindows', boolean, [hwnd, self.callback, W.LPARAM]),
            ('GetWindow', hwnd, [hwnd, uint]), ('GetParent', hwnd, [hwnd]),
            ('GetDlgItem', hwnd, [hwnd, C.c_int]), ('GetDlgCtrlID', C.c_int, [hwnd]),
            ('IsWindowEnabled', boolean, [hwnd]), ('IsWindowVisible', boolean, [hwnd]),
            ('GetClassNameW', C.c_int, [hwnd, W.LPWSTR, C.c_int]),
            ('PostMessageW', boolean, [hwnd, uint, W.WPARAM, W.LPARAM]),
            ('SendMessageTimeoutW', C.c_ssize_t, [hwnd, uint, W.WPARAM, W.LPARAM,
                                                uint, uint, C.POINTER(C.c_size_t)])]:
            fn = getattr(self.user, name)
            fn.restype, fn.argtypes = result, args
        self.handle, thread, self.pid, self.tid = api.CreateProcess(
            str(exe), subprocess.list2cmdline([str(exe), MODE]), None, None, False,
            0, None, str(folder), subprocess.STARTUPINFO())
        api.CloseHandle(thread)

    def owned(self, h):
        pid = W.DWORD()
        return bool(h and self.user.GetWindowThreadProcessId(h, C.byref(pid)) and pid.value == self.pid)

    def visible(self, h):
        return self.owned(h) and self.user.IsWindowVisible(h)

    def ready(self, h):
        return self.visible(h) and self.user.IsWindowEnabled(h)

    def cls(self, h):
        buf = C.create_unicode_buffer(128)
        self.user.GetClassNameW(h, buf, len(buf))
        return buf.value.lower()

    def windows(self, parent=None):
        found = []
        def visit(h, _):
            if self.visible(h):
                found.append(h)
            return True
        if parent is None:
            self.user.EnumWindows(self.callback(visit), 0)
        else:
            require(self.owned(parent), 'Dialog ownership changed')
            self.user.EnumChildWindows(parent, self.callback(visit), 0)
        return found

    def wait(self, read, action, seconds=15):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            require(self.api.WaitForSingleObject(self.handle, 0) != 0, 'Editor exited during ' + action)
            result = read()
            if isinstance(result, ET.Element) or result:
                return result
            time.sleep(POLL)
        raise TimeoutError(action)

    def post(self, h, msg):
        require(self.ready(h) and self.user.PostMessageW(h, msg, 0, 0), 'Cannot post to owned control')

    def message(self, h, msg, length, buf):
        result = C.c_size_t()
        require(self.owned(h) and self.user.SendMessageTimeoutW(
            h, msg, length, C.addressof(buf), 0x22, 1500, C.byref(result)), 'Control message failed')
        return result.value

    def type_path(self, edit, path):
        # DirectUI caches its suggested name. WM_SETTEXT alone may update
        # the visible control but not the Shell's internal choice. Deliver
        # edit notifications through the owned control, never SendInput.
        target = str(path)
        require(path.is_absolute() and not path.exists()
                and not set(target).intersection('\r\n\x00'), 'Unexpected sample location')
        result = C.c_size_t()

        def send(msg, first, second):
            require(self.ready(edit) and self.user.SendMessageTimeoutW(
                edit, msg, first, second, 0x22, 1500, C.byref(result)), 'Dialog edit unavailable')

        time.sleep(.25)  # Initial Shell selection is outside the two measured intervals.
        send(0x00B1, 0, -1)  # EM_SETSEL all
        encoded = target.encode('utf-16le')
        for i in range(0, len(encoded), 2):
            send(0x0102, int.from_bytes(encoded[i:i+2], 'little'), 1)  # WM_CHAR
        time.sleep(.25)
        require(self.text(edit) == target, 'Filename changed during Shell validation')

    def text(self, h):
        buf = C.create_unicode_buffer(1024)
        self.message(h, 0x000D, len(buf), buf)  # WM_GETTEXT
        return buf.value

    def item(self, key):
        h = self.user.GetDlgItem(self.main, key)
        require(self.owned(h), f'Missing editor control {key}')
        return h

    def dialog(self):
        # Some shell versions host the owned popup on a second UI thread.
        popup = self.user.GetWindow(self.main, 6)  # GW_ENABLEDPOPUP
        for h in dict.fromkeys([popup, *self.windows()]):
            if not self.visible(h) or h == self.main:
                continue
            if self.cls(h) != '#32770' or self.user.GetWindow(h, 4) != self.main:  # GW_OWNER
                continue
            ok, cancel = (self.user.GetDlgItem(h, i) for i in (1, 2))
            if not self.visible(ok) or not self.ready(cancel):
                continue
            candidates = []
            for edit in self.windows(h):
                if self.cls(edit) != 'edit' or not self.ready(edit):
                    continue
                parent, chain = edit, []
                while parent and parent != h and self.owned(parent) and len(chain) < 12:
                    chain.append((self.cls(parent), self.user.GetDlgCtrlID(parent)))
                    parent = self.user.GetParent(parent)
                if parent == h and filename_edit(chain):
                    candidates.append(edit)
            if len(candidates) == 1:
                return h, candidates[0], ok, cancel
        return None

    def diagnose(self, key):
        # Keep filenames, typed values and all other processes out of CI logs.
        print('Dialog timeout', key, 'main enabled', bool(self.ready(self.main)), flush=True)
        for h in self.windows():
            if h == self.main:
                continue
            print('Owned top-level', self.cls(h), 'owner_is_main',
                  self.user.GetWindow(h, 4) == self.main, 'enabled', bool(self.ready(h)), flush=True)
            for child in self.windows(h):
                if self.cls(child) not in ('edit', 'button', 'combobox', 'comboboxex32', 'directuihwnd'):
                    continue
                chain = []
                while child and child != h and self.owned(child) and len(chain) < 10:
                    chain.append((self.cls(child), self.user.GetDlgCtrlID(child), bool(self.ready(child))))
                    child = self.user.GetParent(child)
                print('Dialog controls', chain, flush=True)

    def choose(self, key, path, cancel=False):
        button = self.item(key)
        expected = {102: '打开', 104: '导出 Word'}[key]
        require(self.cls(button) == 'button' and self.ready(button) and self.text(button) == expected,
                'Missing or mismatched toolbar button')
        start = CLOCK()
        self.post(button, 0x00F5)  # BM_CLICK, actual Open or Export Word button
        try:
            dialog, edit, ok, no = self.wait(self.dialog, 'File dialog not ready')
        except TimeoutError:
            self.diagnose(key)
            raise
        ready = CLOCK()
        if key == 104:
            self.type_path(edit, path)
        else:
            value = C.create_unicode_buffer(str(path))
            require(self.message(edit, 0x000C, 0, value), 'Filename rejected')
        self.wait(lambda: self.text(edit) == str(path) and self.ready(ok), 'Filename mismatch')
        require(self.user.GetWindow(dialog, 4) == self.main and
                self.user.GetDlgItem(dialog, 2 if cancel else 1) == (no if cancel else ok),
                'File dialog changed before confirmation')
        confirm = CLOCK()
        self.post(no if cancel else ok, 0x00F5)
        if cancel or key == 102:
            self.wait(lambda: not self.visible(dialog) and self.ready(self.main), 'Dialog did not close')
            return
        try:
            root = self.wait(lambda: reopen(path), 'No reopenable DOCX', 45)
        except (TimeoutError, RuntimeError):
            self.diagnose(key)
            status = self.text(self.item(206)) if self.visible(self.main) else ''
            print('Export diagnostics', dict(dialog=bool(self.visible(dialog)),
                  archived='已保存并存档' in status, expected_name=path.name in status,
                  writing='正在后台导出' in status, fault=(self.profile/'failure.txt').exists(),
                  archives=len(list(self.profile.glob('Records/*'))),
                  files=[(p.suffixes, p.stat().st_size) for p in path.parent.glob('*')]), flush=True)
            raise
        done = CLOCK()
        self.wait(lambda: self.ready(button) and '已保存并存档' in self.text(self.item(206)),
                  'Export did not finish archiving')
        return root, {'button_to_dialog_ms': (ready-start)/1e6, 'path_excluded_ms': (confirm-ready)/1e6,
                      'confirm_to_reopen_ms': (done-confirm)/1e6}

    def load(self, path, pages, number):
        self.main = self.wait(lambda: next((h for h in self.windows()
                              if self.cls(h) == 'xxtx.letter.windows' and self.ready(h)), None), 'No editor')
        self.wait(lambda: self.ready(self.user.GetDlgItem(self.main, 102)), 'Missing open button')
        self.choose(102, path)
        self.wait(lambda: number in self.text(self.item(206))
                  and re.search(rf'(?<!\d){pages}\s*页', self.text(self.item(205)))
                  and self.ready(self.item(104)), 'Unexpected preview pages')

    def close(self, successful):
        try:
            if successful:
                self.post(self.main, 0x0010)  # WM_CLOSE
                require(self.api.WaitForSingleObject(self.handle, 8000) == 0
                        and self.api.GetExitCodeProcess(self.handle) == 0, 'Unclean editor shutdown')
        finally:
            if self.api.WaitForSingleObject(self.handle, 0) != 0:
                self.api.TerminateProcess(self.handle, 1)
                self.api.WaitForSingleObject(self.handle, 5000)
            self.api.CloseHandle(self.handle)


def run_case(exe, folder, name, draft, pages):
    folder.mkdir()
    source = folder / 'input.json'
    source.write_text(json.dumps(draft, ensure_ascii=False), encoding='utf-8')
    dest = folder / 'out'
    dest.mkdir()
    saved, cancelled = dest / 'saved.docx', dest / 'cancelled.docx'
    app = Editor(exe, folder)
    success = False
    try:
        app.load(source, pages, '甲发〔2026〕12号' if name == 'dispatch' else 'BFWY/HN-2026-10-012')
        root, timing = app.choose(104, saved)
        count = verify(saved, draft, root)
        checksum = digest(saved)
        app.choose(104, cancelled, cancel=True)
        success = True
    finally:
        app.close(success)
    # Check again after the editor and its workers have exited.
    require(list(dest.iterdir()) == [saved] and digest(saved) == checksum, 'Cancel changed the destination')
    records = list((app.profile / 'Records').iterdir())
    require(len(records) == 1 and not list((app.profile / 'Staging').iterdir()), 'Unexpected archive/staging')
    manifest = json.loads((records[0] / '登记.json').read_bytes())
    require(manifest['status'] == 'saved' and manifest['sha256'] == checksum
            and digest(records[0] / '输出.docx') == checksum, 'Saved and archived DOCX differ')
    return dict(case=name, native_preview_pages=pages, inline_images=count, docx_sha256=checksum,
                bytes=saved.stat().st_size, cancel_no_output=True, **timing)


def main():
    check_filename_edit()
    require(sys.platform == 'win32' and os.getenv('GITHUB_ACTIONS') == 'true'
            and os.getenv('RUNNER_ENVIRONMENT') == 'github-hosted', 'Requires GitHub-hosted Windows')
    exe = Path(os.environ['LOCALAPPDATA']) / 'Programs/XXTX-Letter-Native/LetterNative.exe'
    require((SAMPLES / 'ui-proof/success.txt').is_file(), 'Run the native self-check first')
    require(digest(exe) == digest(SAMPLES / 'LetterNative.exe')
            and MODE.encode('utf-16le') in exe.read_bytes(), 'Missing matching isolated editor build')
    work = Path(tempfile.mkdtemp(prefix='docx-gui-', dir=os.environ['RUNNER_TEMP']))
    print('Temporary hosted profile created.', flush=True)
    report = dict(commit=os.getenv('GITHUB_SHA'), exe_sha256=digest(exe), poll_ms=POLL*1000, cases=[])
    for name, draft, pages in fixtures():
        print('Hosted case', name, flush=True)
        result = run_case(exe, work / name, name, draft, pages)
        report['cases'].append(result)
        print(json.dumps(result), flush=True)
    (SAMPLES / 'ui-proof/docx-gui-timing.json').write_text(json.dumps(report, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
