'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const api=require('../src/font-sfnt.js'),root=path.resolve(__dirname,'..');
const font=name=>fs.readFileSync(path.join(root,'fonts',name+'.ttf'));
const identities={'Song':['Letter Song','LetterSong-Regular',0],'LetterFang':['Letter Fang','LetterFang-Regular',8]};
function table(bytes,name){
 for(let i=0;i<bytes.readUInt16BE(4);i++){
  const p=12+16*i;
  if(bytes.toString('ascii',p,p+4)===name)return bytes.readUInt32BE(p+8);
 }
 assert.fail('missing '+name);
}
const results=[];
for(const [file,[family,ps,type]] of Object.entries(identities)){
 const data=font(file),normal=api.parse(data),small=api.parse(data,true);
 for(const f of [normal,small]){
  assert.deepEqual(f.family,[family]);assert.equal(f.postscript,ps);assert.equal(f.fsType,type);assert.ok(f.editable);
  assert.ok(f.match(family));
  for(const refused of ['宋体','SimSun','仿宋_GB2312','仿宋','FangSong','Songti SC','__proto__'])assert.ok(!f.match(refused));
  assert.equal(f.missing('工作联系函。ABC123，；：\n第二段').count,0);
  assert.deepEqual(f.missing('𠮷𠮷'),{count:1,examples:['U+20BB7']});
  assert.equal(f.missing('\ud800\u200d\ufe0f\u{10ffff}').count,4);
 }
 // Compare the compact bitmap with direct lookup across map boundaries,
 // including controls outside cmap, BMP gaps, and supplementary characters.
 for(const cp of [0,8,9,10,11,12,13,14,32,0xa0,0x3000,0x4e00,0x9fff,0xfffe,0xffff,0x10000,0x20000,0x2f920,0x2f921,0x10ffff]){
  const text=String.fromCodePoint(cp);
  assert.deepEqual(small.missing(text),normal.missing(text),file+' U+'+cp.toString(16));
 }
 const malformed=data.subarray(0,80);
 assert.throws(()=>api.parse(malformed));
 const bad=Buffer.from(data);
 bad.writeUInt32BE(0x7fffffff,20);assert.throws(()=>api.parse(bad));
 const os2=table(data,'OS/2');
 for(const bit of [2,4,6,0x100,0x108,0x200,0x208,1,0x80,0xffff]){
  const copy=Buffer.from(data);copy.writeUInt16BE(bit,os2+8);
  const f=api.parse(copy);
  assert.equal(f.editable,[0x100,0x108].includes(bit));assert.ok(!f.subset);
 }
 // Exercise the family and PostScript checks independently, without
 // redistributing or writing an altered font to disk.
 for(const ids of [[1,16],[6]]){
  const copy=Buffer.from(data),head=table(data,'name'),start=head+data.readUInt16BE(head+4);
  for(let i=0;i<data.readUInt16BE(head+2);i++){
   const p=head+6+i*12;
   if([0,3].includes(data.readUInt16BE(p))&&ids.includes(data.readUInt16BE(p+6)))copy[start+data.readUInt16BE(p+10)+1]=88;
  }
  assert.equal(api.parse(copy).match(family),false);
 }
 const block=data.subarray(0,60),prior=Buffer.from(block),key='{AC0D6E30-42BC-4016-BCBA-39401825992E}';
 const encoded=api.deobfuscate(block,key);
 assert.deepEqual(block,prior);
 assert.notEqual(encoded[0],block[0]);
 assert.ok(Buffer.from(encoded.subarray(32)).equals(block.subarray(32)));
 assert.ok(Buffer.from(api.deobfuscate(encoded,key)).equals(block));
 assert.throws(()=>api.deobfuscate(block,'bad'));
 results.push({family,ps,type,missing:normal.missing('𠮷'),compactAgrees:true,negativeChecks:true});
}
for(const invalid of [null,undefined,-1,0x10000,0.5])assert.ok(!api.embedding(invalid).editable);
console.log(JSON.stringify({passed:true,fonts:results},null,2));
