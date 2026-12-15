"""Check TrueType directories, sparse glyph indices, and original outline bytes."""
import os
from functools import lru_cache
from pathlib import Path
from struct import unpack_from,iter_unpack

def u32(data,at):
    return unpack_from('>I',data,at)[0]

def u16(data,at):
    return unpack_from('>H',data,at)[0]

def checksum(data):
    return sum(n for n, in iter_unpack('>I',data+b'\0'*(-len(data)%4))) & 0xffffffff

def read(data,check=False):
    result={}
    for i in range(u16(data,4)):
        name,expected,start,length=unpack_from('>4sIII',data,12+i*16)
        assert start%4==0 and start+length<=len(data)
        table=data[start:start+length]
        if name==b'head':
            table=table[:8]+b'\0'*4+table[12:]
        if check:
            assert checksum(table)==expected,name
        result[name]=table
    return result

@lru_cache(2)
def original(song):
    file=Path(__file__).resolve().parent.parent/'fonts'/('Song.ttf' if song else 'LetterFang.ttf')
    return read(file.read_bytes())

def verify(cid):
    font=cid['/FontDescriptor']['/FontFile2'].get_data()
    assert checksum(font)==0xb1b0afba
    base=original('Song' in str(cid['/BaseFont']))
    actual=read(font,True)
    assert {b'head',b'maxp',b'loca',b'glyf',b'hmtx',b'hhea'} <= set(actual)
    # The native subsetter is free to select short offsets when the outlines fit.
    offsets=actual[b'loca']
    old=base[b'loca']
    if not u16(actual[b'head'],50):
        from struct import pack
        offsets=b''.join(pack('>I',v*2) for v, in iter_unpack('>H',offsets))
    assert u16(base[b'head'],50)==1
    assert len(offsets)==len(old)==4*(u16(actual[b'maxp'],4)+1)
    assert u32(offsets,len(offsets)-4)==len(actual[b'glyf'])
    references={gid for gid, in iter_unpack('>H',cid['/CIDToGIDMap'].get_data()) if gid}
    keep=set()
    dependencies=set()
    for i in range(len(offsets)//4-1):
        a,b=u32(offsets,i*4),u32(offsets,(i+1)*4)
        assert a<=b<=len(actual[b'glyf'])
        raw=base[b'glyf'][u32(old,i*4):u32(old,(i+1)*4)]
        if i in references and raw:
            assert a!=b,('missing glyph',i)
        if a==b:continue
        keep.add(i)
        assert actual[b'glyf'][a:b].rstrip(b'\0')==raw.rstrip(b'\0'),('outline mismatch',i)
        if u16(raw,0)==65535:
            pos=10
            while True:
                flags,child=unpack_from('>HH',raw,pos)
                dependencies.add(child)
                if not flags&32:break
                pos+=4+(4 if flags&1 else 2)+(2 if flags&8 else 4 if flags&64 else 8 if flags&128 else 0)
    assert dependencies<=keep and keep and max(references)<len(offsets)//4-1
    print(cid['/BaseFont'],len(keep),'outlines match; composites and checksums verified')

profile=os.environ.get('LA_FONT_PROFILE','system')
assert profile in ('system','ofl-test')
ofl=profile=='ofl-test'


def verify_pdf_font(face):
    cid=face['/DescendantFonts'][0].get_object()
    assert face['/Subtype']=='/Type0' and b'beginbfchar' in face['/ToUnicode'].get_data()
    descriptor=cid['/FontDescriptor']
    if ofl:
        assert face['/Encoding']=='/Identity-H'
        verify(cid)
        assert descriptor['/FontFile2'].get_data()[:4]==b'\0\1\0\0'
    else:
        assert face['/Encoding']=='/UniGB-UCS2-H'
        assert cid['/Subtype']=='/CIDFontType0' and cid['/BaseFont']=='/STSong-Light'
        assert cid['/CIDSystemInfo']['/Ordering']=='GB1' and '/CIDToGIDMap' not in cid
        assert not any(k.startswith('/FontFile') for k in descriptor)
