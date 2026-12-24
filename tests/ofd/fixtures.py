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
