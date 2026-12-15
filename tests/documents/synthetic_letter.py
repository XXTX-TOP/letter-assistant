"""One deterministic, fictitious four-photo case. No user-supplied inputs."""
from base64 import b64encode
from hashlib import shake_256
from pathlib import Path
import json
import struct
import zlib


def image(number, *, large=False):
    # A small high-entropy image exercises both UTF-8 snapshot chunks and
    # base64 transport. The other three are tiny and have distinct bytes.
    w, h = (288,256) if number==1 or large else (24,16)
    def chunk(kind,payload):
        return struct.pack('>I',len(payload))+kind+payload+struct.pack('>I',zlib.crc32(kind+payload))
    data=shake_256(('fixture-%d'%number).encode()).digest(3*w*h)
    pixels=b''.join(b'\0'+data[i:i+3*w] for i in range(0,len(data),3*w))
    png=(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+
         chunk(b'IDAT',zlib.compress(pixels))+chunk(b'IEND',b''))
    return png,{'w':w,'h':h,'url':'data:image/png;base64,'+b64encode(png).decode('ascii')}


def fixture(folder):
    folder=Path(folder)
    rows=['请按附件核对四个位置。📄']+[
        '%d、现场项目第%d项。收到记录后，请逐项复核证据、登记材料并确认下一次检查的时间。'%(i,i)
        for i in range(1,25)]
    draft=dict(version=1,embed=False,level='普通',sync=True,template='legacy',mode='both',
               footerMode='standard',subject='关于核对工程附图的函',to='示例收文部门',numberYear='',
               numberMonth='',seq='018',date='2026-12-15',closing='请复核后回复。',
               attachment='测试清单.pdf\n示例视频.mov',org='示例单位',branch='测试分部',stem='LH',
               agent='',receiver='',salute='auto',signDate='2026-12-15',body='\n'.join(rows),
               marks={'body':[[2,4,3,'FF0000','fzTitle']]},blocks=[])
    for i in (2,1,3,4):
        png,pic=image(i)
        (folder/('Figure-%d.png'%i)).write_bytes(png)
        draft['blocks'].append(dict(kind='photo',caption='合成附图%d'%i,trade='',drawing='',
                                    place='',problem='',advice='',pics=[pic]))
    def write(name,data):
        (folder/name).write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    write('typed.letterdoc',draft)
    write('working.letterdoc',{**draft,'body':rows[0]})
    return draft
