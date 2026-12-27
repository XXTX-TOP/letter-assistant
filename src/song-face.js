function songFace(bytes,faceIndex=0){
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const U=o=>d.getUint32(o),S=o=>d.getUint16(o);
 const collection=U(0)===0x74746366;
 if(faceIndex!==0&&(faceIndex!==1||!collection||U(8)<2))throw Error('Invalid font index');
 const at=collection?U(12+faceIndex*4):0;
 if(U(at)!==0x10000||S(at+4)>256)throw Error('Only TrueType is supported');
 const n=S(at+4),header=12+16*n,tags={};let len=header;
 for(let i=0;i<n;i++){
  const pos=at+12+16*i,off=U(pos+8),size=U(pos+12);
  if(off+size>bytes.length||len+size>50000000)throw Error('Invalid font');
  const tag=U(pos);
  if(tag===0x4f532f32&&(tags[tag]!==undefined||size<10||off<at+header))throw Error('Invalid OS/2 table');
  tags[tag]=off;len+=Math.ceil(size/4)*4;
 }
 const names=tags[0x6e616d65],os2=tags[0x4f532f32];
 if(!names||!os2||![0,8,0x100,0x108].includes(S(os2+8)))throw Error('Unsupported embedding');
 let simsun=false;
 for(let i=0;i<S(names+2);i++){
  const r=names+6+12*i;if(S(r+6)!==1||S(r)!==3)continue;
  const start=names+S(names+4)+S(r+10);
  const family=new TextDecoder('utf-16be').decode(bytes.slice(start,start+S(r+8)));
  if((faceIndex?['新宋体','NSimSun']:['宋体','SimSun']).includes(family))simsun=true;
 }
 if(!simsun)throw Error('Expected SimSun');
 if(!at)return bytes;
 const out=new Uint8Array(len),v=new DataView(out.buffer);
 out.set(bytes.slice(at,at+header));let next=header,head=0;
 for(let i=0;i<n;i++){
  const r=12+16*i,off=U(at+r+8),size=U(at+r+12);
  if(U(at+r)===0x68656164)head=next;
  out.set(bytes.subarray(off,off+size),next);
  v.setUint32(r+8,next);next+=Math.ceil(size/4)*4;
 }
 if(!head)throw Error('No head');
 v.setUint32(head+8,0);let sum=0;
 for(let off=0;off<out.length;off+=4)sum=(sum+v.getUint32(off))>>>0;
 v.setUint32(head+8,(0xb1b0afba-sum)>>>0);
 return out;
}
if(typeof module!=='undefined')module.exports=songFace;
