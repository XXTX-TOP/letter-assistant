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
