'use strict';
// Tiny synthetic table records, never passed to a renderer or saved as a font.
const assert=require('node:assert/strict');
const officeFaces=require('../src/font-library'),songFace=require('../src/song-face'),subset=require('../src/font-subset');
function face(family,bits,size=10){
 const n=Buffer.from(family,'utf16le').swap16(),tables={
  'OS/2':Buffer.alloc(12),name:Buffer.alloc(30+2*n.length),maxp:Buffer.alloc(6),head:Buffer.alloc(54),
  loca:Buffer.alloc(6),glyf:Buffer.alloc(10),cmap:Buffer.alloc(40)
 };
 tables['OS/2'].writeUInt16BE(bits,8);
 const names=tables.name;
 names.writeUInt16BE(2,2);names.writeUInt16BE(30,4);
 for(const i of [0,1]){
  const r=6+12*i;
  names.writeUInt16BE(3,r);names.writeUInt16BE(1,r+2);names.writeUInt16BE(i?6:1,r+6);
  names.writeUInt16BE(n.length,r+8);names.writeUInt16BE(i*n.length,r+10);n.copy(names,30+i*n.length);
 }
 tables.maxp.writeUInt16BE(2,4);tables.loca.writeUInt16BE(5,4);tables.glyf.writeUInt16BE(1);
 const c=tables.cmap;
 c.writeUInt16BE(1,2);c.writeUInt16BE(3,4);c.writeUInt16BE(10,6);c.writeUInt32BE(12,8);
 c.writeUInt16BE(12,12);c.writeUInt32BE(28,16);c.writeUInt32BE(1,24);
 c.writeUInt32BE(0x5de5,28);c.writeUInt32BE(0x5de5,32);c.writeUInt32BE(1,36);
 const rows=Object.entries(tables),head=Buffer.alloc(12+16*rows.length);
 head.writeUInt32BE(65536);head.writeUInt16BE(rows.length,4);
 let off=head.length;
 rows.forEach(([tag,b],i)=>{
  const p=12+16*i;head.write(tag,p);head.writeUInt32BE(off,p+8);
  head.writeUInt32BE(tag==='OS/2'?size:b.length,p+12);off+=b.length;
 });
 return Buffer.concat([head,...Object.values(tables)]);
}
module.exports=face;
if(require.main===module){
 const allowed=bits=>{const bytes=face('SimSun',bits);return [
  officeFaces.editable({bits}),
  ...[songFace,subset.rights].map(check=>{try{check(bytes);return true}catch(_){return false}})
 ]};
 const short=face('SimSun',0,8);
 let accepted=false;
 try{songFace(short);accepted=true}catch(_){}
 console.log(JSON.stringify({truncatedAccepted:accepted,reserved:allowed(1),restricted:allowed(2),preview:allowed(4)}));
 assert.equal(accepted,false);assert.throws(()=>subset.rights(short));
 const invalid=face('SimSun',0);
 invalid.writeUInt32BE(0,20);
 assert.throws(()=>songFace(invalid));assert.throws(()=>subset.rights(invalid));
 for(const bits of [0,8,256,264])assert.deepEqual(allowed(bits),[true,true,true]);
 for(const bits of [1,2,4,6,10,12,128,512,520,65535])assert.deepEqual(allowed(bits),[false,false,false]);
 assert.equal(officeFaces.editable({}),false);
 assert.equal(officeFaces.editable({bits:'0'}),false);
 console.log('PASS: unsupported, unknown and truncated embedding permissions rejected');
}
