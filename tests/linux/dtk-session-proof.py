"""Classify evidence from an isolated runner. Never discover desktop processes."""
from pathlib import Path
import os


def classify(report, native_server, native_shell, desktop):
    """A candidate is not a pass. Require app protocol, pixels and input too."""
    result = {'Treeland': '未测', 'DDE': '未测'}
    if native_server == 'weston':
        return dict(result, reason='Weston 合成桌面')
    if native_server != 'treeland':
        return dict(result, reason='缺少独立 Treeland 服务进程证据')
    protocol = report.get('wayland') or {}
    if not (report.get('platform') == 'wayland' and report.get('displayPresent') is False
            and report.get('plugin', '').startswith('libqwayland')
            and report.get('compositor', '').lower() == 'treeland'
            and all(protocol.get(k) is True for k in
                    ('xdgToplevel', 'configureAcknowledged', 'bufferCommitted'))
            and report.get('keyboardEvents') is True and report.get('previewRestored') is True
            and report.get('title') and report.get('secondLine') and report.get('pinyin')):
        return dict(result, reason='缺少原生 Wayland 协议、画面或输入记录')
    result['Treeland'] = '待复核'
    if not native_shell or not {'dde', 'deepin'}.intersection(desktop.lower().split(':')):
        return dict(result, reason='缺少同会话 DDE Shell 或桌面标识')
    return dict(result, DDE='待复核', reason='需对照独立桌面会话、画面与输入日志')


def executable(child, names):
    # Only processes started by this test. No pgrep, session bus or host scan.
    if child is None or child.poll() is not None:
        return None
    exe = Path('/proc') / str(child.pid) / 'exe'
    for name in names:
        try:
            if exe.samefile(Path('/usr/bin') / name) and child.poll() is None:
                return name
        except OSError:
            continue
    return None


def probe(report, server, shell=None):
    # A future isolated DDE harness must supply its own shell Popen handle.
    compositor = executable(server, ('weston', 'treeland'))
    desktop_shell = executable(shell, ('dde-shell',)) if compositor == 'treeland' else None
    return classify(report, compositor, desktop_shell, os.environ.get('XDG_CURRENT_DESKTOP', ''))


def self_test():
    protocol = dict(xdgToplevel=True, configureAcknowledged=True, bufferCommitted=True)
    sample = dict(platform='wayland', compositor='Treeland', displayPresent=False,
                  plugin='libqwayland.so', wayland=protocol, keyboardEvents=True,
                  previewRestored=True, title=True, secondLine=True, pinyin=True)
    unknown = {'Treeland': '未测', 'DDE': '未测'}
    for server in ('weston', None):
        assert unknown.items() <= classify(sample, server, 'dde-shell', 'DDE').items()
    for key in sample:
        partial = sample.copy()
        del partial[key]
        assert unknown.items() <= classify(partial, 'treeland', 'dde-shell', 'DDE').items()
    for delta in ({'platform': 'xcb'}, {'displayPresent': True}, {'plugin': 'libqxcb.so'},
                  {'wayland': dict(protocol, bufferCommitted=False)}, {'compositor': 'Weston'}):
        assert unknown.items() <= classify(dict(sample, **delta), 'treeland', 'dde-shell', 'DDE').items()
    assert classify(sample, 'treeland', None, 'DDE')['DDE'] == '未测'
    assert classify(sample, 'treeland', 'dde-shell', 'GNOME')['DDE'] == '未测'
    candidate = classify(sample, 'treeland', 'dde-shell', 'Deepin:DDE')
    assert candidate['Treeland'] == candidate['DDE'] == '待复核'
    print('PASS synthetic session classification only; no desktop started')


if __name__ == '__main__':
    self_test()
