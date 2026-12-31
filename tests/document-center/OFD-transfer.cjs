'use strict';
// Real transfer/reader/observer scripts, in-memory File and ZIP. The DOM,
// OFDRW decoder and paint completion are controlled substitutes for WebKit.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {test}=require('node:test');
const {File}=require('node:buffer');
const {crc32}=require('node:zlib');
const vm=require('node:vm');
const swift=readFileSync('packaging/OFDReader.swift','utf8');
const transfer=swift.match(/private static let transfer="""([\s\S]*?)"""/)[1];
const watch=swift.match(/web\.callAsyncJavaScript\("""([\s\S]+?)""",arguments:\[:\],in:nil,in:\.defaultClient/)[1];
const reader=readFileSync('packaging/ofd/reader.js','utf8').replace('FONT_BASE64','AA==');
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const chunkBytes=192*1024;
function zip(xml) {
 const name=Buffer.from('OFD.xml'),body=Buffer.from(xml),checksum=crc32(body);
 const local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50,0);
 central.writeUInt32LE(0x02014b50,0);
 for(const [part,p] of [[local,14],[central,16]]){
  part.writeUInt32LE(checksum,p);
  part.writeUInt32LE(body.length,p+4);
  part.writeUInt32LE(body.length,p+8);
  part.writeUInt16LE(name.length,p+12);
 }
 end.writeUInt32LE(0x06054b50,0);
 end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
 end.writeUInt32LE(central.length+name.length,12);
 end.writeUInt32LE(local.length+name.length+body.length,16);
 return Buffer.concat([local,name,body,central,name,end]);
}
function view(mode='ok') {
 const elements=new Map(),files=[],decoded=[],observers=new Set();
 const get=id=>{
  if(!elements.has(id))elements.set(id,{value:'1',getContext(){return {fillRect(){}}}});
  return elements.get(id);
 };
 const input={
  type:'file',files:[],disabled:false,
  dataset:new Proxy({readResult:'ok'},{set(target,k,v){
   target[k]=v;
   for(const f of observers)queueMicrotask(f);
   return true;
  }}),
  addEventListener(k,f){this[k]=f},
  dispatchEvent(e){
   assert.equal(e.type,'change');assert(e.bubbles);
   files.push(input.files[0]);this.change();
  },
  set value(v){assert.equal(v,'');this.files=[]}
 };
 elements.set('file',input);
 const document={getElementById:get};
 let paint,timeout;
 const OFDRWViewer={OFDDocument:{async open({source,onWarning}){
  assert.equal(source.kind,'arraybuffer');
  decoded.push(Buffer.from(source.data));
  if(mode==='decode')throw Error('synthetic');
  if(mode==='review')onWarning({code:'synthetic'});
  return {pageCount:1,async getPage(){
   return {getViewport:()=>({width:80,height:100}),render:()=>({promise:new Promise((resolve,reject)=>{
    paint=()=>mode==='render'?reject(Error('synthetic')):resolve();
   })})};
  },async close(){}};
 }}};
 class DOMParser{
  parseFromString(){return {getElementsByTagNameNS:()=>[],getElementsByTagName:()=>[]}}
 }
 const page=vm.createContext({document,OFDRWViewer,DOMParser,TextDecoder,atob});
 vm.runInContext(reader,page);
 const world=vm.createContext({document,File,atob,Event,
  DataTransfer:class{constructor(){this.files=[];this.items={add:f=>this.files.push(f)}}},
  MutationObserver:class{constructor(f){this.f=f}observe(){observers.add(this.f)}disconnect(){observers.delete(this.f)}},
  setTimeout(f){timeout=f;return 1},clearTimeout(){timeout=undefined}});
 const send=vm.runInContext('(async(ticket,total,offset,chunk)=>{'+transfer+'})',world);
 const observe=vm.runInContext('(async()=>{'+watch+'})',world);
 return {files,input,paper:get('paper'),decoded,world,page,observe,paint:()=>paint(),timeout:()=>timeout(),
  push:(bytes,offset=0,ticket='synthetic',total=bytes.length)=>
   send(ticket,total,offset,bytes.subarray(offset,offset+chunkBytes).toString('base64'))};
}
test('scoped blocks retain exactly one byte-identical File and wait for first paint',async()=>{
 const v=view(),bytes=zip('<OFD>'+' '.repeat(chunkBytes)+'</OFD>');
 assert.equal(await v.push(bytes),chunkBytes);
 assert.equal(v.input.dataset.readResult,undefined);
 assert(v.input.disabled);assert.equal(v.files.length,0);
 const state=v.world.letterOFDTransfer;
 assert.equal(v.page.letterOFDTransfer,undefined);
 assert.equal(await v.push(bytes),-1);
 assert.equal(await v.push(bytes,chunkBytes,'other'),-1);
 assert.equal(await v.push(bytes,chunkBytes+1),-1);
 assert.equal(await v.push(bytes,chunkBytes),bytes.length);
 assert.equal(v.world.letterOFDTransfer,undefined);
 assert(state.bytes.every(x=>!x));assert.equal(v.input.files.length,0);
 assert.equal(v.files.length,1);assert.equal(v.files[0].name,'document.ofd');
 assert.deepEqual(Buffer.from(await v.files[0].arrayBuffer()),bytes);
 let result;
 const observing=v.observe().then(value=>{result=value});
 await turn();
 assert.deepEqual(v.decoded,[bytes]);assert(v.paper.hidden);assert.equal(result,undefined);
 assert.equal(await v.push(bytes),-1);
 v.paint();await observing;await turn();
 assert.equal(result,0);assert.equal(v.input.dataset.readResult,'ok');assert(!v.paper.hidden);
 assert(!v.input.disabled);assert.equal(v.files.length,1);
});
test('review stays visible while broken inputs, external XML, decoder and paint failures do not succeed',async()=>{
 for(const [mode,bytes,code] of [
  ['review',zip('<OFD/>'),1],['invalid',Buffer.from('invalid'),3],
  ['invalid',zip('<OFD>https://example.invalid</OFD>'),3],
  ['decode',zip('<OFD/>'),4],['render',zip('<OFD/>'),5]
 ]){
  const v=view(mode);
  await v.push(bytes);await turn();
  if(mode==='review'||mode==='render')v.paint();
  await turn();
  assert.equal(await v.observe(),code);
  assert.equal(v.input.dataset.readResult,mode);
  assert.equal(v.paper.hidden,mode!=='review');
  assert.equal(v.decoded.length,mode==='invalid'?0:1);
 }
});
test('bad sizes, missing start, late completion and timeout fail closed',async()=>{
 const v=view(),bytes=zip('<OFD/>');
 assert.equal(await v.push(Buffer.alloc(0)),-1);
 assert.equal(await v.push(bytes,0,'synthetic',32*1024*1024+1),-1);
 assert.equal(await v.push(bytes,1),-1);
 assert.equal(v.files.length,0);
 await v.push(bytes);await turn();
 const observer=v.observe();
 v.timeout();v.paint();await turn();
 assert.equal(await observer,6);
});
