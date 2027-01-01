'use strict';
// One synthetic smoke case locally. Bulk differential coverage is hosted only.
const fs=require('node:fs'),vm=require('node:vm'),z=require('node:zlib');
const assert=require('node:assert/strict');
const full=process.argv.includes('--hosted');
if(full)require('../hosted-only.cjs');
const source=name=>fs.readFileSync('src/'+name,'utf8');
const bytes=fs.readFileSync('src/rust/document.wasm');
const hash=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
const lexicon=require('../../src/general-office-lexicon.js');
const layout=require('../../src/layout.js');
const payload=source('document-core.js').replace('%%DOCUMENT_WASM%%',bytes.toString('base64')).replace('%%DOCUMENT_DIGEST%%',hash);
const props={Uint8Array,Uint16Array,Uint32Array,Blob,TextEncoder,atob,crypto:require('node:crypto').webcrypto};
function load({block=false,bad=false,trap=false,noSIMD=false,trapText=false,noIdle=false,trapLookup=false}={}){
 const instances=[],calls={},idle=[];
 const compile=noSIMD?async()=>{throw new WebAssembly.CompileError('SIMD128 unavailable')}:WebAssembly.compile;
 const wasm={...WebAssembly,Module:WebAssembly.Module,compile,Instance:class{
  constructor(program){
   const {exports:e}=new WebAssembly.Instance(program);
   instances.push(e);
   const observe=name=>(...args)=>{
    calls[name]=(calls[name]||0)+1;
    if(trap&&name==='update'&&calls.update===2)throw Error('synthetic interrupted chunk');
    if(trapText&&name==='characters'&&calls.characters===2)throw Error('synthetic interrupted text');
    if(trapLookup&&name==='lookup')throw Error('synthetic interrupted lookup');
    return e[name](...args);
   };
   this.exports={...e,update:observe('update'),characters:observe('characters'),lookup:observe('lookup')};
  }
 }};
 const schedule=callback=>idle.push(callback);
 const context=vm.createContext({...props,WebAssembly:block?undefined:wasm,
  requestIdleCallback:noIdle?undefined:schedule,setTimeout:noIdle?schedule:undefined});
 const code=[bad?payload.replace(hash,'bad'):payload,
   source('layout.js').replace("'%%PRINT_RULES%%'",()=>source('print-rules.json')),
   source('docx.js'),source('general-office-lexicon.js'),source('smart-format/source.js'),
   '({core:letterDocumentCore,crc:documentCRC,layout:northLayout,lex:letterGeneralOfficeLexicon,format:letterFormatSource})'
 ].join('\n');
 return {...vm.runInContext(code,context),instances,calls,idle};
}
async function allowIndex(t){
 await t.core.prepare();
 assert.equal(t.idle.length,1);
 t.idle.shift()();
 await new Promise(resolve=>setImmediate(resolve));
}
const meta={schema:'letter-general-office-lexicon/v1',words:'供水管网\n消防联动控制盘\n系统管理文件\n系统管理模式'};
const data=Uint8Array.from({length:131073},(_,i)=>i*19+(i>>>3));
const expected=(b,seed=-1)=>~z.crc32(b,(~seed)>>>0);
const clean=e=>assert(new Uint8Array(e.memory.buffer,e.input(),e.capacity()*2).every(n=>!n),'retained source material');
const plain=x=>JSON.parse(JSON.stringify(x));
(async()=>{
 const t=load();
 const index=t.lex.create(meta);
 assert.equal(index.resolve('账号消防联动控制'),null);
 assert.equal(index.stats().loaded,false);
 assert.equal(t.instances.length,0);
 await t.core.prepare();
 assert.equal(t.idle.length,0);
 const view=data.subarray(1);
 assert.equal(t.crc(view,193),expected(view,193));
 const text='𠀀\n'.repeat(683)+'汉\n';
 assert.equal(t.layout.characters(text),684);
 assert.deepEqual(t.layout.positions(text),layout.positions(text));
 assert.equal(t.format.fromText(text).blocks.map(b=>b.text+b.eol).join(''),text);
 clean(t.instances[0]);
 assert.equal(index.find('消防联动控制'),'盘');
 assert.deepEqual(plain(index.resolve('系统管')),lexicon.create(meta).resolve('系统管'));
 assert.equal(t.instances.length,1);
 assert(!t.calls.lookup);
 await allowIndex(t);
 assert(!t.calls.lookup,'building the index must not replay any user query');
 assert.equal(index.find('消防联动控制'),'盘');
 assert.deepEqual(plain(index.resolve('系统管')),lexicon.create(meta).resolve('系统管'));
 assert(t.calls.update&&t.calls.lookup);
 const sparse='甲'.repeat(3000)+' ';
 assert.equal(t.layout.characters(sparse),3000);
 assert.equal(t.format.fromText(sparse).blocks[0].text,sparse);
 assert.equal(t.calls.characters,1);
 assert.equal(t.instances[0].boundaries,undefined);
 assert.equal(t.instances.length,1);clean(t.instances[0]);
 for(const e of t.instances){
  assert.equal(e.memory.buffer.byteLength,262144);
  assert.equal(e.input()%4,0);
  assert.throws(()=>e.memory.grow(1),RangeError);
 }
 const retry=load({trap:true});
 await retry.core.prepare();
 assert.equal(retry.crc(data,253),expected(data,253));
 assert.equal(retry.calls.update,2);clean(retry.instances[0]);
 console.log('PASS embedded Rust smoke, views, Unicode, term lookup, chunk retry and clearing',t.calls);
 if(!full)return;
 const unavailable=load({noIdle:true,trapLookup:true});
 const delayed=unavailable.lex.create(meta);
 assert.equal(delayed.find('消防联动控制'),'盘');
 await allowIndex(unavailable);
 assert.equal(delayed.find('消防联动控制'),'盘');
 assert.equal(delayed.find('消防联动控制'),'盘');
 assert.equal(unavailable.calls.lookup,1);
 assert.equal(unavailable.idle.length,0);
 for(const option of [{bad:true},{block:true},{noSIMD:true}]){
  const js=load(option);
  await js.core.prepare();
  assert.equal(js.crc(view),expected(view));
  assert.equal(js.layout.characters(text),684);
  assert.equal(js.layout.characters(text),684);
  assert.equal(js.lex.create(meta).find('消防联动控制'),'盘');
  assert.equal(js.instances.length,0);
 }
 // Run all 65,536 code units at every lane offset, plus carry-over
 // between each pair of lanes and between adjacent scratch chunks.
 for(let pad=0;pad<8;pad++){
  for(let lo=0;lo<65536;lo+=8192){
   const units=String.fromCharCode(...Array.from({length:8192},(_,i)=>lo+i));
   const raw='甲'.repeat(pad)+units+'𠮷\ud800\ud800\udc00\udc00';
   assert.equal(t.core.characters(raw),layout.characters(raw));
  }
  for(const pair of ['𠮷','\ud800\ud800','\udc00\ud800','\u2028\u205f']){
   const raw='甲'.repeat(pad)+(pair+'甲'.repeat(6)).repeat(511)+pair;
   assert.equal(t.core.characters(raw),layout.characters(raw));
  }
 }
 const long='项目𠀀 行A1\t复核😊\u3000'.repeat(3000);
 assert.equal(long.length,42000);
 assert.equal(t.layout.characters(long),layout.characters(long));
 const failed=load({trapText:true});
 await failed.core.prepare();
 assert.equal(failed.layout.characters(long+long),layout.characters(long+long));
 assert.equal(failed.calls.characters,2);clean(failed.instances[0]);
 console.log('PASS all UTF-16 units at eight lane offsets, 42000-unit sample, SIMD rejection and text retry');
 const wide=Uint8Array.from({length:1048691},(_,i)=>i*79+(i>>>5));
 for(const n of [0,1,7,8,9,65535,65536,65537,73727,73728,73729,131071,131072,131073,262144,1048577]){
  const b=wide.subarray(3,n+3);
  const c=t.crc(b.subarray(0,71));
  assert.equal(t.crc(b.subarray(71),c),expected(b));
  assert.equal(t.crc(b),expected(b));
 }
 for(const edge of ['𠀀','\ud800\ud800','\udc00','\r\n','\n','\r','\u2028','\u2029','\ufeff','👩🏽‍💻','e\u0301']){
  const boundary='甲'.repeat(18430)+edge+'复核';
  assert.equal(t.core.characters(boundary),layout.characters(boundary));
  const input='甲'.repeat(65534)+edge+' ྂ\t\n乙😃\r\n'.repeat(9000)+'\r\n附件：末段';
  // Exercise raw block boundaries as well as the sparse-prefix fallback.
  assert.equal(t.core.characters(input),layout.characters(input));
  assert.equal(t.layout.characters(input),layout.characters(input));
  assert.deepEqual(t.layout.positions(input),layout.positions(input));
  const parts=t.format.fromText(input).blocks;
  assert.equal(parts.map(x=>x.text+x.eol).join(''),input);
  assert.deepEqual(Array.from(parts,x=>x.eol),[...input.matchAll(/\r\n|[\r\n\u2028\u2029]/g)].map(m=>m[0]).concat(''));
  assert.equal(parts.at(-1).locked,true);
 }
 const words=JSON.parse(fs.readFileSync('data/general-office-lexicon/catalog.json')).terms.map(x=>x[0]);
 const independent=load();
 await independent.core.prepare();
 const dataSet={...meta,words:words.join('\n')},js=lexicon.create(dataSet),rs=independent.lex.create(dataSet);
 const previous=independent.calls.lookup??0;
 assert.equal(rs.find('消防联动控制'),js.find('消防联动控制'));
 await allowIndex(independent);
 assert.equal(independent.calls.lookup??0,previous);
 const cases=new Set(['系统管','现场核对管网','账号消防联动控制','未出现的无关词','消防联动控制','设备编号']);
 for(const word of words)for(let i=3;i<=word.length;i++){
  cases.add(word.slice(0,i));cases.add('现场核对'+word.slice(0,i));
 }
 for(const term of cases){
  for(const op of ['find','resolve','allowsExtension'])assert.deepEqual(plain(rs[op](term)),js[op](term),op+term);
 }
 assert(independent.calls.lookup>previous+words.length);
 assert.equal(independent.idle.length,0);
 clean(independent.instances[0]);
 clean(t.instances[0]);
 console.log('PASS differential',words.length,'terms',cases.size,'inputs, UTF-16 block edges, checksum and unavailable Wasm',t.calls);
})().catch(e=>{console.error(e);process.exitCode=1});
