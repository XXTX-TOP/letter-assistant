"""Package the immutable, approved OFL faces once for both desktop editors.

The 32-byte little-endian prefix is magic, original byte count, DOCX CRC,
packed CRC and the 16-byte reversed OOXML key. What follows is raw DEFLATE,
usable as-is by ZIP. A preview reverses the first 32 bytes after inflating.
Local/selected fonts never pass through this build step.
"""
import re
import struct
import sys
import zlib
from pathlib import Path
from hashlib import sha256

ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT))
from distribution_fonts import ALLOWED,check_distribution


def keys():
    text=(ROOT/'src/docx.js').read_text(encoding='utf-8')
    data=re.search(r'const fonts=\[(.*?)\];',text).group(1)
    found=re.findall(r"'([0-9A-F]{8}-[0-9A-F-]{27})'",data)
    if len(found)!=len(ALLOWED):
        raise ValueError("Font keys changed; check the OOXML mapping")
    return [bytes.fromhex(key.replace('-',''))[::-1] for key in found]


def mask(data,key):
    return bytes(v^key[i%16] for i,v in enumerate(data[:32]))+data[32:]


def verify(path,name,key):
    verify_bytes(path.read_bytes(),name,key)


def verify_bytes(container,name,key):
    magic,size,crc,packed_crc,saved=struct.unpack('<4sIII16s',container[:32])
    if magic!=b'FDF1' or saved!=key or size>20_000_000 or zlib.crc32(container[32:])!=packed_crc:
        raise ValueError("Damaged font header")
    compressed=zlib.decompressobj(-15)
    data=compressed.decompress(container[32:],size+1)
    if len(data)!=size or not compressed.eof or compressed.unused_data or zlib.crc32(data)!=crc:
        raise ValueError("Font CRC or payload length changed")
    if sha256(mask(data,key)).hexdigest()!=ALLOWED[name]:
        raise ValueError("Decompressed font differs from approved asset")


def encode(name,key):
    if name not in ALLOWED:
        raise ValueError('Only approved public fonts are supported')
    data=mask((ROOT/'fonts'/name).read_bytes(),key)
    codec=zlib.compressobj(6,zlib.DEFLATED,-15)
    body=codec.compress(data)+codec.flush()
    return struct.pack('<4sIII16s',b'FDF1',len(data),zlib.crc32(data),zlib.crc32(body),key)+body


def build(dest,check_only=False):
    check_distribution()
    for name,key in zip(ALLOWED,keys()):
        result=dest/(Path(name).stem+'.deflate')
        if not check_only:
            result.write_bytes(encode(name,key))
        verify(result,name,key)
        print('Matching original OFL face',name,'DEFLATE bytes',result.stat().st_size)


if __name__=='__main__':
    build(Path(sys.argv[1]),'--verify' in sys.argv)
