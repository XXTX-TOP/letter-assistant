"""Synthetic contract only. This does not start a compositor or an editor."""
from pathlib import Path
import runpy

from PIL import Image, ImageDraw

wl = runpy.run_path(str(Path(__file__).with_name('dtk-wayland.py')))
outer = dict(DISPLAY=':89', XAUTHORITY='mock', WAYLAND_SOCKET='7', QT_QPA_PLATFORM='xcb')
inner = wl['client_env'](outer)
assert outer['DISPLAY'] == ':89' and not {'DISPLAY', 'XAUTHORITY', 'WAYLAND_SOCKET'}.intersection(inner)
assert inner['QT_QPA_PLATFORM'] == 'wayland' and inner['WAYLAND_DISPLAY'] == wl['SOCKET']
trace = """-> xdg_wm_base#5.get_xdg_surface(new id xdg_surface#9, wl_surface#8)
-> xdg_surface#9.get_toplevel(new id xdg_toplevel#10)
xdg_surface#9.configure(42)
-> xdg_surface#9.ack_configure(42)
-> wl_surface#8.attach(wl_buffer#12, 0, 0)
-> wl_surface#8.commit()
wl_keyboard#3.enter(43, wl_surface#8, array[0])
wl_keyboard#3.key(44, 111, 30, 1)
-> wl_surface#8.attach(wl_buffer#13, 0, 0)
-> wl_surface#8.commit()
"""
for sep in ('@', '#'):
    proof, log = wl['protocol'](trace.replace('#', sep) + 'unrelated diagnostic\n')
    assert all(proof.values()) and 'unrelated' not in log
for bad in (trace.replace('ack_configure(42)', 'ack_configure(41)'),
            trace.replace('wl_surface#8.attach', 'wl_surface#18.attach'),
            trace.replace('get_toplevel', 'get_popup'), trace.replace('wl_keyboard#3.key', 'wl_keyboard#4.key'),
            trace.replace('wl_buffer#13', 'nil'),
            trace.replace('wl_surface#8.attach(wl_buffer#13', 'wl_surface#12.attach(wl_buffer#13'),
            trace.split('-> wl_surface#8.attach(wl_buffer#13')[0]):
    try:
        wl['protocol'](bad)
    except AssertionError:
        continue
    raise AssertionError('incomplete Wayland trace accepted')

blank = Image.new('RGB', wl['SIZE'], 'white')
title = blank.copy()
for x in (10, 900):
    ImageDraw.Draw(title).text((x, 90), 'draft731', 'black')
assert wl['pair'](blank, title, True)
left = title.copy()
ImageDraw.Draw(left).text((10, 183), 'sample731', 'black')
both = left.copy()
ImageDraw.Draw(both).text((709, 148), 'sample731', 'black')
assert wl['pair'](title, both)
assert not wl['pair'](title, left)
assert wl['restored'](title, both, title) is title
stale = title.copy()
ImageDraw.Draw(stale).text((709, 148), 'sample731', 'black')
assert not wl['restored'](title, both, stale)
assert not wl['restored'](title, both, left)
for x in (10, 709):
    ImageDraw.Draw(left).line((x, 148, x, 164), 'black')
assert not wl['pair'](title, left)
print('PASS synthetic environment, trace and dual-pane checks only; no Wayland session')

# A final screenshot alone must not certify keyboard composition or exact text.
ime = wl['PINYIN']
main_focus = b'wl_keyboard#14.enter(5, wl_surface#16, array[0])'
dialog_focus = b'wl_keyboard#14.enter(125, wl_surface#28, array[8])'
assert not ime['editor_focused'](b'')
assert ime['editor_focused'](main_focus)
assert not ime['editor_focused'](main_focus + dialog_focus + b'wl_surface#28.destroy()')
assert not ime['editor_focused'](main_focus + b'wl_keyboard#14.leave(8, wl_surface#16)')
assert ime['editor_focused'](main_focus + dialog_focus + main_focus)
hidden = blank.copy()
ImageDraw.Draw(hidden).line((9, 104, 1270, 104), fill=(177, 177, 177))
assert ime['preview_hidden'](hidden)
assert not ime['preview_hidden'](blank)
for point in [(754, 75), (746, 102), (800, 104), (756, 113), (712, 240)]:
    residual = hidden.copy()
    residual.putpixel(point, (77, 77, 77))
    assert not ime['preview_hidden'](residual)
assert inner['QT_IM_MODULE'] == 'fcitx' and 'DISPLAY' not in inner
presses = ''.join(f'wl_keyboard#14.key(1, 2, {code}, 1)\n' if code else
                  'wl_pointer#7.button(3, 4, 272, 1)\n'
                  for code in (44, 35, 24, 49, 34, 0, 34, 22, 24, 0, 57))
assert len(ime['check_keys'](presses)) == 11
assert ime['check_copy'](b'{"title":"draft731","body":"letter731\\n\\u4e2d\\u56fd"}', '中国') == 'letter731\n中国'
assert ime['check_copy'](b'{"title":"draft731","body":"letter731\\n"}', '') == 'letter731\n'
for fn, args in [
    ('check_keys', (presses.replace('272, 1', '272, 0', 1),)),
    ('check_keys', (presses.replace('57, 1', '28, 1'),)),
    ('check_keys', (presses.replace('35, 1', '44, 1'),)),
    ('check_copy', (b'{"title":"draft731","body":"letter731\\nzhongguo"}', '中国')),
    ('check_copy', (b'{"title":"draft731","body":"letter731\\n\\u4e2d"}', '')),
]:
    try:
        ime[fn](*args)
    except AssertionError:
        continue
    raise AssertionError('invalid composition or undo receipt accepted')
print('PASS synthetic Pinyin input sequence and saved text contracts only; no actual IME')
