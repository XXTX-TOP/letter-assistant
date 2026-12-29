'use strict';
// One in-memory package. Synthetic face bytes exercise embedding, never read an installed font.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {createRequire}=require('node:module'),{inflateRawSync}=require('node:zlib');
const file=require.resolve('../src/docx.js'),code=fs.readFileSync(file,'utf8');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
const text='虚构检查记录𠀀'.repeat(3300);
const model={project:true,embed:true,faceIDs:[],pageStyle:'none',family:'宋体',size:12,
 geo:{w:11906,h:16838,t:1000,r:1000,b:1000,l:1000,header:500,footer:500}};
async function pack(Stream=ReadableStream,Codec=CompressionStream){
 const snapshots=[],fonts=new Uint8Array(128).fill(19);
 class CountBlob extends Blob{
  constructor(parts,options){
   super(parts,options);
   if(!options&&parts.length===1&&ArrayBuffer.isView(parts[0]))snapshots.push(this.size);
  }
 }
 const env={module:{exports:{}},require:createRequire(file),TextEncoder,Uint8Array,Response,
  Blob:CountBlob,CompressionStream:Codec,ReadableStream:Stream};
 vm.runInNewContext(code,env);
 const writer=env.module.exports({esc:s=>s},{
  readFont:async()=>new Uint8Array(128).fill(7),
  projectWriter:(m,{p,run,imageRun})=>[p(run(text)),p(imageRun(new CountBlob([png],{type:'image/png'}),72,36))]
 });
 const out=Buffer.from(await (await writer(model,fonts)).arrayBuffer());
 assert(fonts.every(x=>x===19));
 const parts=new Map(),methods=new Map();
 let pos=0;
 while(out.readUInt32LE(pos)===0x04034b50){
  const nameEnd=pos+30+out.readUInt16LE(pos+26),name=out.toString('utf8',pos+30,nameEnd);
  const start=nameEnd+out.readUInt16LE(pos+28),end=start+out.readUInt32LE(pos+18);
  const mode=out.readUInt16LE(pos+8),packed=out.subarray(start,end);
  assert([0,8].includes(mode));
  const bytes=mode===8?inflateRawSync(packed):packed;
  assert.equal(bytes.length,out.readUInt32LE(pos+22));
  assert.equal(~env.module.exports.crc(bytes)>>>0,out.readUInt32LE(pos+14));
  parts.set(name,bytes);methods.set(name,mode);pos=end;
 }
 assert.equal(out.readUInt32LE(pos),0x02014b50);
 const xml=parts.get('word/document.xml').toString();
 assert(xml.includes(text)&&xml.includes('<wp:extent cx="914400" cy="457200"/>'));
 assert.deepEqual(parts.get('word/media/image3.png'),png);
 for(const i of [1,2])assert.equal(parts.get('word/fonts/font'+i+'.odttf').length,128);
 return {parts,mode:methods.get('word/document.xml'),snapshots};
}
(async()=>{
 const views=[];
 const compressed=await pack(class extends ReadableStream{
  constructor(source){
   super({pull(c){source.pull({enqueue(v){views.push(v);c.enqueue(v)},close(){c.close()}})}});
  }
 });
 const size=compressed.parts.get('word/document.xml').length;
 console.log({size,temporarySnapshots:compressed.snapshots});
 assert.equal(compressed.mode,8);
 assert.deepEqual(compressed.snapshots,[]);
 assert.deepEqual(views.map(v=>v.byteLength),[128,128,65536,size-65536]);
 assert.equal(views[2].buffer,views[3].buffer);
 const legacy=await pack(null);
 assert.equal(legacy.mode,8);
 assert.deepEqual(legacy.snapshots,[128,128,size]);
 assert.deepEqual(legacy.parts,compressed.parts);
 const wrapped=await pack(ReadableStream,class extends CompressionStream{
  constructor(mode){if(mode==='deflate-raw')throw Error('wrapper only');super(mode)}
 });
 assert.equal(wrapped.mode,8);
 assert.deepEqual(wrapped.parts,compressed.parts);
 const failed=await pack(ReadableStream,class {constructor(){throw Error('unsupported')}});
 assert.equal(failed.mode,0);
 assert.deepEqual(failed.parts,compressed.parts);
 const interrupted=await pack(ReadableStream,class extends TransformStream{
  constructor(){super({transform(){throw Error('compression interrupted')}})}
 });
 assert.equal(interrupted.mode,0);
 assert.deepEqual(interrupted.parts,compressed.parts);
})().catch(e=>{console.error(e);process.exitCode=1});
