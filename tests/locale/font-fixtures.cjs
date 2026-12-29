'use strict';
// In-memory minimal cmap fixtures. No binary fixtures or user fonts are distributed.
function font(format){
 const f=Buffer.alloc(112),a=(n,x)=>f.writeUInt16BE(x,n),b=(n,x)=>f.writeUInt32BE(x,n);
 b(0,0x10000);a(4,2);
 f.write('maxp',12);b(20,44);b(24,6);a(48,32);
 f.write('cmap',28);b(36,52);b(40,60);a(54,1);a(56,3);a(58,format===4?1:10);b(60,12);
 a(64,format);
 if(format===4){
  a(66,32);a(70,4);a(78,0x35e9);a(80,0xffff);a(84,0x35e9);a(86,0xffff);
  a(88,65537-0x35e9);a(90,1);
 }else{
  b(68,28);b(76,1);b(80,0x2bb37);b(84,0x2bb39);b(88,4);
 }
 return f;
}
function collection(version=2){
 const t=Buffer.alloc(416);
 const a=(n,x)=>t.writeUInt16BE(x,n),b=(n,x)=>t.writeUInt32BE(x,n);
 t.write('ttcf',0);a(4,version);b(8,2);b(12,32);b(16,224);
 for(const [off,fmt,title] of [[32,4,'Basic Han'],[224,12,'Plane Two']]){
  b(off,0x10000);a(off+4,3);
  const table=(i,tag,pos,length)=>{
   const x=off+12+i*16;
   t.write(tag,x);b(x+8,pos);b(x+12,length);
  };
  table(0,'maxp',92,6); // Shared table preceding the second face.
  table(1,'cmap',off+68,60);
  table(2,'name',off+128,18+2*title.length);
  a(96,32);
  font(fmt).copy(t,off+68,52);
  const name=off+128;
  a(name+2,1);a(name+4,18);a(name+6,3);a(name+8,1);a(name+10,0x409);
  a(name+12,4);a(name+14,2*title.length);
  for(let j=0;j<title.length;j++)a(name+18+2*j,title.charCodeAt(j));
 }
 return t;
}
module.exports={font,collection};
