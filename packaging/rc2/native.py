"""Native staging only. No account access, user directories, app launch or signing commands."""
import hashlib
import os
from pathlib import Path
import subprocess as sp

ROOT = Path(__file__).resolve().parents[2]
BASE = '856bcd68eb76e408ea97fdf394db31b7c4988e3f'
TREE = '1871b764d506a3eee1b98baf6ac4442bb15cf398'
VERSION = '1.6.12-rc.2'
SHORT = '1.6.12'
BUILD = '20'
ID = 'com.xxtx.letter-assistant.rc2'
NAME = '工作联系函助手 RC2'
EXE = 'LetterAssistantRC2'
ICON_SHA = '7197f0c37285e09c7f5fdcd832060d930b8d73ac11129e51f20b0c5617bd044b'
NATIVE = ('main', 'MacWorkspace', 'MacInspector', 'NativeHelp', 'NativeMedia', 'NativeFiles', 'LayoutProof')


def git(*args):
    return sp.check_output(['git', '-C', str(ROOT), *args], env=dict(
        os.environ, GIT_NO_LAZY_FETCH='1', GIT_ALLOW_PROTOCOL='file', GIT_NO_REPLACE_OBJECTS='1'))


def origin():
    if git('rev-parse', BASE + '^{tree}').decode().strip() != TREE:
        raise ValueError('Unexpected desktop source tree')
    return {p.decode(): info.split()[2].decode() for row in git('ls-tree','-r','-z',BASE).split(b'\0')
            if row for info,p in [row.split(b'\t',1)] if info.startswith((b'100644 ', b'100755 '))}


def checked(files, name):
    path = ROOT / name
    if name not in files or path.resolve() != path or path.is_symlink():
        raise ValueError('Unexpected source path ' + name)
    raw = path.read_bytes()
    if hashlib.sha1(b'blob %d\0' % len(raw) + raw).hexdigest() != files[name]:
        raise ValueError('Source does not match ' + BASE + ' for ' + name)
    return raw


def replace(text, old, new=''):
    if text.count(old) != 1:
        raise ValueError('Expected one source anchor ' + old)
    return text.replace(old, new)


def cut(text, first, after):
    if text.count(first) != 1 or text.count(after) != 1:
        raise ValueError('Check staging boundaries ' + first + ' | ' + after)
    start = text.index(first)
    return text[:start] + text[text.index(after, start + len(first)):]


def isolate(name, s):
    if name == 'main':
        for row in ('    private let updates = UpdateMenu()', '    private lazy var peers = NativePeer(page)',
                    '    private lazy var vault = NativeVault(page)',
                    '    func applicationDidBecomeActive(_ notification: Notification) { updates.activated() }'):
            s = replace(s, row + '\n')
        for first, after in (
            ('        let preview=Bundle.main.bundleIdentifier==','        appMenu.addItem(withTitle: "退出'),
            ('        config.userContentController.addScriptMessageHandler(vault,','        config.userContentController.add(self,name:"wordDirty")'),
            ('        if !preview {','        if let helpBook {NSApp.registerUserInterfaceItemSearchHandler'),
            ('    @objc private func installWordAddin()', '    @objc private func showGuide('),
            ('        if peers.running {','        guard wordDirty else')):
            s = cut(s,first,after)
        s = replace(s, 'window.title=preview ? "工作联系函助手 · 预览版" : "工作联系函助手"',
                    'window.title="工作联系函助手 · ' + VERSION + ' 内部测试"')
        s = replace(s, ';peers.finish();vault.stopWatching();updates.applyOnExit()')
        s = replace(s, ';peers.finish();vault.suspendTransfer()')
        s = replace(s, 'OSLog(subsystem:"com.xxtx.letter-assistant"', 'OSLog(subsystem:"' + ID + '"')
    elif name == 'MacWorkspace':
        s = replace(s,'        ("peerButton", "同网协作", "person.2.badge.plus", "j"),\n')
        s = replace(s,',ID("peerButton")')
    elif name == 'NativeMedia':
        s = replace(s, '        Self.faces.values.removeAllObjects()\n')
        # Keep the native thumbnail renderer. File-picked typefaces travel as
        # ArrayBuffers via IndexedDB, never through a path on the native bridge.
        s = cut(s,'        let key=ObjectIdentifier(task as AnyObject),page=self.page',
                '    func webView(_ webView:WKWebView,stop task:')
        s = replace(s, '    func webView(_ webView:WKWebView,stop task:', '''        task.didFailWithError(URLError(.unsupportedURL))
    }
    func webView(_ webView:WKWebView,stop task:''')
        marker = '    // Keep the original resource names for the 1.6.0 updater.'
        if s.count(marker) != 1 or not s.rstrip().endswith('throw URLError(.fileDoesNotExist)\n    }\n}'):
            raise ValueError('Check NativeMedia font boundary')
        s = s[:s.index(marker)] + '}\n'
    for forbidden in ('Fonts.noindex', '/Library/Fonts/', 'DFonts/', 'UpdateMenu(', 'WordAddin.', 'NativePeer(', 'NativeVault('):
        if forbidden in s:
            raise ValueError(name + ' still contains ' + forbidden)
    return s


def stage_swift(files, path):
    path.mkdir()
    paths = []
    for name in NATIVE:
        target = path / (name+'.swift')
        target.write_text(isolate(name,checked(files,'packaging/'+target.name).decode()),encoding='utf-8')
        paths.append(str(target))
    return paths


def info(minimum):
    return dict(CFBundleName=NAME, CFBundleDisplayName=NAME, CFBundleIdentifier=ID, CFBundleExecutable=EXE,
                CFBundleShortVersionString=SHORT, CFBundleVersion=BUILD, CFBundlePackageType='APPL',
                CFBundleDevelopmentRegion='zh_CN', CFBundleSupportedPlatforms=['MacOSX'],
                CFBundleIconFile='Letter.icns', NSHighResolutionCapable=True, LSMinimumSystemVersion=minimum,
                NSHumanReadableCopyright='作者：熊世洁　邮箱：xxtxtop@gmail.com',
                NSAppleEventsUsageDescription='仅手动选择 Word 核页时读取本机副本。',
                LetterCandidateVersion=VERSION)


def compile_mac(paths, arch, out, cache, minimum):
    if arch not in ('arm64','x86_64'):
        raise ValueError(arch)
    sp.run(['swiftc','-parse-as-library','-O','-j','2','-target',arch+'-apple-macos'+minimum,
            '-module-cache-path',str(cache),'-framework','Cocoa','-framework','WebKit',
            *paths,'-o',str(out)],check=True)
