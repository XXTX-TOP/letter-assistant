from pathlib import Path
import zipfile,sys,zlib,struct
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
ns='http://www.ofdstandard.org'
def xml(body):return body.replace('<ofd:', '<ofd:',1).encode()
root=f'<ofd:OFD xmlns:ofd="{ns}" Version="1.1" DocType="OFD"><ofd:DocBody><ofd:DocRoot>Doc_0/Document.xml</ofd:DocRoot></ofd:DocBody></ofd:OFD>'
document=f'<ofd:Document xmlns:ofd="{ns}"><ofd:CommonData><ofd:MaxUnitID>30</ofd:MaxUnitID><ofd:PageArea><ofd:PhysicalBox>0 0 210 297</ofd:PhysicalBox></ofd:PageArea><ofd:PublicRes>PublicRes.xml</ofd:PublicRes><ofd:DocumentRes>DocumentRes.xml</ofd:DocumentRes></ofd:CommonData><ofd:Pages><ofd:Page ID="1" BaseLoc="Pages/Page_0/Content.xml"/><ofd:Page ID="2" BaseLoc="Pages/Page_1/Content.xml"/></ofd:Pages></ofd:Document>'
public=f'<ofd:Res xmlns:ofd="{ns}" BaseLoc="Res"><ofd:Fonts><ofd:Font ID="3" FontName="Letter Fang" FamilyName="Letter Fang"/></ofd:Fonts></ofd:Res>'
res=f'<ofd:Res xmlns:ofd="{ns}" BaseLoc="Res"><ofd:MultiMedias><ofd:MultiMedia ID="4" Type="Image" Format="PNG"><ofd:MediaFile>sample.png</ofd:MediaFile></ofd:MultiMedia></ofd:MultiMedias></ofd:Res>'
def page(n):
 return f'<ofd:Page xmlns:ofd="{ns}"><ofd:Content><ofd:Layer ID="10"><ofd:TextObject ID="11" Boundary="10 10 170 20" Font="3" Size="8"><ofd:TextCode X="0" Y="10">第{n}页 文件测试 OFD</ofd:TextCode></ofd:TextObject><ofd:ImageObject ID="12" Boundary="20 40 30 30" CTM="30 0 0 30 0 0" ResourceID="4"/></ofd:Layer></ofd:Content></ofd:Page>'
def chunk(t,b):return struct.pack('>I',len(b))+t+b+struct.pack('>I',zlib.crc32(t+b))
img=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',2,2,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b'\0\xff\0\0\xff\0\0'*2))+chunk(b'IEND',b'')
entries={'OFD.xml':root,'Doc_0/Document.xml':document,'Doc_0/PublicRes.xml':public,'Doc_0/DocumentRes.xml':res,'Doc_0/Res/sample.png':img,'Doc_0/Pages/Page_0/Content.xml':page(1),'Doc_0/Pages/Page_1/Content.xml':page(2)}
def write(name,patch={},compression=zipfile.ZIP_DEFLATED):
 with zipfile.ZipFile(out/(name+'.ofd'),'w',compression=compression) as z:
  for k,v in (entries|patch).items():z.writestr(k,v)
write('valid')
write('traversal',{'../escape.xml':'<x/>'})
write('entity',{'OFD.xml':'<!DOCTYPE OFD [<!ENTITY evil SYSTEM "file:///etc/passwd">]>'+root})
write('external',{'Doc_0/Document.xml':document.replace('PublicRes.xml','https://example.invalid/payload')})
write('signed',{'Doc_0/Signs/Signature.xml':'<x/>'})
write('action',{'OFD.xml':root.replace('</ofd:OFD>','<ofd:Actions/></ofd:OFD>')})
write('bomb',{'bomb.xml':'A'*500000})
p=out/'encrypted.ofd';b=bytearray((out/'valid.ofd').read_bytes());i=b.find(b'PK\x01\x02');b[i+8]|=1;p.write_bytes(b)

# Generated synthetic 16x16 red JPEGs, Pillow encode/decode verified once.
# Fixed bytes avoid a runtime or CI dependency on Pillow.
import base64,hashlib
jpeg_baseline=base64.b64decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAAQABADAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAgJ/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8Ai9KbfwAAB//Z',validate=True)
jpeg_progressive=base64.b64decode('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wgARCAAQABADAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAWAQEBAQAAAAAAAAAAAAAAAAAABwj/2gAMAwEAAhADEAAAAYvKd/AD/8QAFBABAAAAAAAAAAAAAAAAAAAAIP/aAAgBAQABBQIf/8QAFBEBAAAAAAAAAAAAAAAAAAAAIP/aAAgBAwEBPwEf/8QAFBEBAAAAAAAAAAAAAAAAAAAAIP/aAAgBAgEBPwEf/8QAFBABAAAAAAAAAAAAAAAAAAAAIP/aAAgBAQAGPwIf/8QAFBABAAAAAAAAAAAAAAAAAAAAIP/aAAgBAQABPyEf/9oADAMBAAIAAwAAABAAD//EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQMBAT8QH//EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQIBAT8QH//EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAT8QH//Z',validate=True)
assert hashlib.sha256(jpeg_baseline).hexdigest()=='3af8c0d03733371069b4f0c434e10d5f344c5c43960d58abaea632db180a5956'
assert hashlib.sha256(jpeg_progressive).hexdigest()=='5eef2cdc4ed2cdeae4fb56b5140b6c256a8971104cb64b17b7e540c4b51dbb6b'
def write_jpeg(name,image):
 jpeg_res=res.replace('Format="PNG"','Format="JPEG"').replace('sample.png','sample.jpg')
 with zipfile.ZipFile(out/(name+'.ofd'),'w',compression=zipfile.ZIP_STORED) as z:
  for k,v in entries.items():
   if k=='Doc_0/Res/sample.png':continue
   z.writestr(k,jpeg_res if k=='Doc_0/DocumentRes.xml' else v)
  z.writestr('Doc_0/Res/sample.jpg',image)
write_jpeg('valid-jpeg',jpeg_baseline)
write_jpeg('progressive-jpeg',jpeg_progressive)
oversized=bytearray(jpeg_baseline)
sof=oversized.index(b'\xff\xc0')
struct.pack_into('>HH',oversized,sof+5,65535,65535)
write_jpeg('jpeg-pixels',oversized)
write_jpeg('jpeg-segments',jpeg_baseline[:2]+b'\xff\xe0\x00\x02'*4097+jpeg_baseline[2:])
write_jpeg('jpeg-no-sof',b'\xff\xd8\xff\xda\x00\x08\x01\x01\x00\x00?\x00\xff\xd9')
bad_png=bytearray(img);bad_png[7]=0
write('png-signature',{'Doc_0/Res/sample.png':bad_png})
