// Read-only Unicode cmap probe for a file explicitly selected by the user. No system scan or embedding.
const letterLocaleCoverage=(()=>{
 'use strict';
 const limit=64*1024*1024;
 const check=ok=>{if(!ok)throw new Error('error.font')};
 const space=/[\s\p{Cc}]/u,complex=/[\p{M}\p{Cf}\u{1f3fb}-\u{1f3ff}]/u;
 function open(input){
  const bytes=ArrayBuffer.isView(input)?new Uint8Array(input.buffer,input.byteOffset,input.byteLength):
   input instanceof ArrayBuffer?new Uint8Array(input):null;
  check(bytes&&bytes.length>=12&&bytes.length<=limit);
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=n=>data.getUint16(n),u32=n=>data.getUint32(n);
  const collection=u32(0)===0x74746366;
  const count=collection?u32(8):1;
  const header=collection?12+count*4+(u16(4)===2?12:0):0;
  if(collection)check([1,2].includes(u16(4))&&u16(6)===0&&count>0&&count<=256&&header<=bytes.length);
  function directory(index){
   const offset=collection?u32(12+4*index):0;
   check(offset>=header&&offset+12<=bytes.length&&[0x00010000,0x4f54544f,0x74727565].includes(u32(offset)));
   const amount=u16(offset+4),end=offset+12+amount*16;
   check(amount&&amount<=1024&&end<=bytes.length);
   // Collection tables can be shared and *precede* a face directory. All offsets are file-relative.
   return (tag,min,optional=false)=>{
    for(let p=offset+12;p<end;p+=16)if(u32(p)===tag){
     const start=u32(p+8),length=u32(p+12);
     check(start>=header&&(start>=end||start+length<=offset)&&length>=min&&start+length<=bytes.length);
     return [start,start+length];
    }
    check(optional);
    return null;
   };
  }
  function displayName(table){
   const range=table(0x6e616d65,6,true);
   if(!range)return '';
   const [start,end]=range,n=u16(start+2),strings=start+u16(start+4);
   check(n<=4096&&start+6+12*n<=strings&&strings<=end);
   let name='',score=0;
   for(let k=0;k<n;k++){
    const pos=start+6+12*k,platform=u16(pos),id=u16(pos+6);
    const quality=id===4?3:id===6?2:id===1?1:0;
    if(quality<=score||!(platform===0||platform===3))continue;
    const len=u16(pos+8),p=strings+u16(pos+10);
    if(!len||len%2||len>512||p+len>end)continue;
    let value='';
    for(let j=p;j<p+len;j+=2)value+=String.fromCharCode(u16(j));
    if(/[\p{C}]/u.test(value)||!value.trim())continue;
    name=value.trim();score=quality;
    if(score===3)break;
   }
   return name;
  }
  const tables=Array.from({length:count},(_,i)=>directory(i));
  const names=Object.freeze(tables.map(displayName));
  function select(index=names.length===1?0:-1){
   check(Number.isInteger(index)&&index>=0&&index<tables.length);
   return map(tables[index],u16,u32);
  }
  return Object.freeze({names,select});
 }
 function fromFont(input,index){return open(input).select(index)}
 function map(table,u16,u32){
  const glyphs=u16(table(0x6d617870,6)[0]+4);
  const [base,end]=table(0x636d6170,4),records=u16(base+2);
  check(glyphs>0&&u16(base)===0&&records>0&&records<=512&&base+4+records*8<=end);
  // Prefer one full Unicode repertoire. A BMP-only file cannot prove supplementary support.
  const subtables=[];
  for(let i=0;i<records;i++){
   const off=base+4+i*8,platform=u16(off),encoding=u16(off+2);
   if(platform!==0&&!(platform===3&&(encoding===1||encoding===10)))continue;
   const pos=base+u32(off+4);
   check(pos>=base+4+records*8&&pos+2<=end);
   const kind=u16(pos);
   if([4,12,13].includes(kind))subtables.push({kind,pos,score:(kind===12?4:kind===13?2:0)+(platform===3?1:0)});
  }
  check(subtables.length>0);
  const {pos,kind}=subtables.sort((a,b)=>b.score-a.score)[0];
  function first(lo,hi,before){
   while(lo<hi){const m=(lo+hi)>>>1;if(before(m))lo=m+1;else hi=m}
   return lo;
  }
  let read;
  if(kind===4){
   check(pos+16<=end);
   const last=pos+u16(pos+2),n=u16(pos+6)/2;
   check(Number.isInteger(n)&&n>0&&pos+16+n*8<=last&&last<=end);
   const ends=pos+14,starts=ends+n*2+2,deltas=starts+n*2,ranges=deltas+n*2;
   check(u16(ends+(n-1)*2)===0xffff);
   let previous=-1;
   for(let j=0;j<n;j++){
    const start=u16(starts+2*j),end=u16(ends+2*j);
    check(start>previous&&start<=end);
    previous=end;
   }
   read=cp=>{
    if(cp>0xffff)return 0;
    const index=first(0,n,j=>u16(ends+2*j)<cp);
    if(index===n)return 0;
    const start=u16(starts+2*index);
    if(cp<start)return 0;
    const ptr=ranges+2*index,delta=u16(deltas+2*index),distance=u16(ptr);
    if(!distance)return (cp+delta)&0xffff;
    const addr=ptr+distance+(cp-start)*2;
    check(!(distance&1)&&addr>=ranges+2*n&&addr+2<=last);
    const gid=u16(addr);
    return gid?(gid+delta)&0xffff:0;
   };
  }else{
   check(pos+16<=end);
   const last=pos+u32(pos+4),n=u32(pos+12),start=pos+16;
   check(n>0&&n<=0x110000&&start+n*12<=last&&last<=end);
   let previous=-1;
   for(let j=start;j<start+n*12;j+=12){
    const lo=u32(j),hi=u32(j+4);
    check(previous<lo&&lo<=hi&&hi<=0x10ffff);
    previous=hi;
   }
   read=cp=>{
    const i=first(0,n,j=>u32(start+j*12+4)<cp);
    const g=start+i*12;
    if(i===n||cp<u32(g))return 0;
    return u32(g+8)+(kind===12?cp-u32(g):0);
   };
  }
  return cp=>{
   check(Number.isInteger(cp)&&cp>=0&&cp<=0x10ffff);
   const id=read(cp);
   return id>0&&id<glyphs;
  };
 }
 function inspect(value,hasGlyph){
  if(typeof value!=='string'||value.length>300000)throw new TypeError('error.font');
  const seen=new Set(),missing=[],unverified=[];
  for(const ch of value){
   if(space.test(ch)||seen.has(ch))continue;
   seen.add(ch);
   const cp=ch.codePointAt(0),available=complex.test(ch)?undefined:hasGlyph?.(cp);
   if(available!==true)(available===false?missing:unverified).push('U+'+cp.toString(16).toUpperCase().padStart(4,'0'));
  }
  const state=!seen.size||typeof hasGlyph!=='function'?'unknown':missing.length?'missing':unverified.length?'partial':'mapped';
  return {state,count:seen.size,missing,unverified};
 }
 return Object.freeze({limit,open,fromFont,inspect});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterLocaleCoverage;
