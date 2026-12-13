"""Build a small immutable glyph/advance index for the two verified OFL fonts.

The editor needs nominal horizontal advances, not hinted device extents. The
index covers only the fonts' common BMP format 4 subtable. Never use this for
user fonts, shaping, missing glyphs or valid surrogate pairs.
"""
from struct import unpack_from, pack_into
from hashlib import sha256
from distribution_fonts import ALLOWED, ROOT


def index(name):
    data = (ROOT/'fonts'/name).read_bytes()
    if sha256(data).hexdigest() != ALLOWED[name]:
        raise ValueError('Unexpected source font')
    u16 = lambda offset: unpack_from('>H', data, offset)[0]
    tables = {}
    for i in range(u16(4)):
        key, _, offset, length = unpack_from('>4sIII', data, 12 + 16*i)
        if offset+length > len(data):
            raise ValueError('Bad table length')
        tables[key] = offset
    em = u16(tables[b'head']+18)
    limit = u16(tables[b'hhea']+34)
    count = u16(tables[b'maxp']+4)
    if em != 1000 or not 0 < limit <= count:
        raise ValueError('Check typeface metrics before using a new font')
    cmap = tables[b'cmap']
    for i in range(u16(cmap+2)):
        platform, enc, start = unpack_from('>HHI', data, cmap+4+i*8)
        sub = cmap+start
        if (platform, enc, u16(sub)) == (3, 1, 4):
            break
    else:
        raise ValueError('No BMP mapping')
    size = u16(sub+6)
    result = bytearray(65536*4)
    for i in range(0, size, 2):
        end = u16(sub+14+i)
        start = u16(sub+16+size+i)
        delta = u16(sub+16+size*2+i)
        off = sub+16+size*3+i
        jump = u16(off)
        for char in range(start, min(end+1, 65535)):
            glyph = char
            if jump:
                glyph = u16(off+jump+2*(char-start))
                if not glyph:
                    continue
            glyph = (glyph+delta) & 0xffff
            if glyph >= count:
                raise ValueError('Out-of-bounds glyph index')
            if glyph:
                width = u16(tables[b'hmtx'] + 4*min(glyph, limit-1))
                pack_into('<HH', result, char*4, glyph, width)
    return result


def build(out):
    for name in ALLOWED:
        (out/(name+'.metrics')).write_bytes(index(name))
