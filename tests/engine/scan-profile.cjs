'use strict';
// Synthetic data only. Measure leaf calls and full JS input/output separately.
require('../hosted-only.cjs');
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const code=fs.readFileSync(process.argv[2]);
const ref=require('../../src/layout.js');
const api=new WebAssembly.Instance(new WebAssembly.Module(code)).exports;
const buf=new Uint16Array(api.memory.buffer,api.input(),api.capacity());
let inputs=0;
function check(s){
 const n=s.length;
 for(let i=0;i<n;i++)buf[i]=s.charCodeAt(i);
 assert.equal(api.characters(n),ref.characters(s));assert.equal(api.first(n),ref.characters(s));
 assert.equal(api.scalar(n),api.characters(n));
 const offsets=ref.positions(s).subarray(1);
 const eols=Array.from(s.matchAll(/\r\n|[\r\n\u2028\u2029]/g),m=>m.index);
 for(const line of [0,1]){
  for(let i=0;i<n;i++)buf[i]=s.charCodeAt(i);
  const size=api.edges(n,line);
  const compare=line?eols:offsets;
  assert.equal(size,compare.length);
  for(let i=0;i<size;i++)assert.equal(buf[i],compare[i]);
 }
 inputs++;
}
for(let i=0;i<8;i++){
 const prefix='甲'.repeat(i);
 for(let a=0;a<65536;a+=8192)check(prefix+String.fromCharCode(...Array.from({length:8192},(_,j)=>j+a)));
 for(const t of ['','𠮷','😊\ud800\ud800\udc00\udc00','\r\n\r\n\u2028\u2029','\r\r\n\n','e\u0301  \t', '会议纪要。','\uffff']){
  check(prefix+t);check(prefix+t.repeat(80));check((prefix+t.repeat(65535)).slice(0,65535));
 }
}
for(let m=0;m<256;m++)check(Array.from({length:8},(_,i)=>m&(1<<i)?'\n':'行').join('')+'末');
console.log('PASS UTF16 and boundary shapes',inputs);
(async()=>{
 const layout=fs.readFileSync('src/layout.js','utf8').replace("'%%PRINT_RULES%%'",()=>fs.readFileSync('src/print-rules.json','utf8'));
 const source=fs.readFileSync('src/smart-format/source.js','utf8');
 const fast=source.replace('globalThis.letterFormatSource=api','globalThis.fast=api').replace(/for\(const match of text\.matchAll.*$/m,String.raw`for(const i of globalThis.getBreaks(text))add(i,text.startsWith('\r\n',i)?'\r\n':text[i]);`);
 assert(fast.includes('getBreaks'));
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({offline:true});
  await p.route('**/*',r=>r.fulfill({status:200,headers:{'content-type':'text/html; charset=utf-8','cross-origin-opener-policy':'same-origin','cross-origin-embedder-policy':'require-corp','content-security-policy':"default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'"},body:'<!doctype html><script>'+layout+'\n'+source+'\n'+fast+'</script>'}));
  await p.goto('https://synthetic.invalid/');
  const out=await p.evaluate(async b64=>{
   if(!crossOriginIsolated)throw Error('clock isolation unavailable');
   const api=new WebAssembly.Instance(await WebAssembly.compile(Uint8Array.from(atob(b64),v=>v.charCodeAt(0)))).exports;
   const buf=new Uint16Array(api.memory.buffer,api.input(),api.capacity());
   const mixed='项目𠀀 行A1\t复核😊\u3000'.repeat(3000);
   const sparse='本次核查情况说明，已收到相关信息。'.repeat(2200)+' ';
   const many='现场巡查记录。\r\n'.repeat(1500);
   const plain='本次核查情况说明，已收到相关信息。'.repeat(2200);
   const corpus={mixed,sparse,plain,many,document:'请核查设备运行记录。'.repeat(40)+'\n'+'本月机房维护记录及巡查报告。'.repeat(2499)+'。',wide:'A\u3000汉字\u200b\u2029原\u200a件\u00a0\u1680\ufeff\u205f'.repeat(2900)};
   let guard=0;
   function time(n,fn){
    const t=performance.now();
    for(let i=0;i<n;i++)guard=(guard+fn())|0;
    return (performance.now()-t)/n;
   }
   function copy(s){for(let i=0;i<s.length;i++)buf[i]=s.charCodeAt(i);return buf[s.length-1]}

   const dwords=new Uint32Array(api.memory.buffer,api.input(),api.capacity()>>>1);
   function byTwo(s) {
    const n=s.length;
    let i=0;
    for(;i+1<n;i+=2)dwords[i>>>1]=s.charCodeAt(i)|(s.charCodeAt(i+1)<<16);
    if(i<n)buf[i]=s.charCodeAt(i);
    return buf[n-1];
   }
   function byFour(s){
    const n=s.length;
    let i=0;
    for(;i+3<n;i+=4){
     buf[i]=s.charCodeAt(i);buf[i+1]=s.charCodeAt(i+1);buf[i+2]=s.charCodeAt(i+2);buf[i+3]=s.charCodeAt(i+3);
    }
    for(;i<n;i++)buf[i]=s.charCodeAt(i);
    return buf[n-1];
   }
   function clear(n){buf.fill(0,0,n);return buf[0]}
   function edges(s,simd,lines){
    copy(s);
    const n=(simd?api.edges:api.boundaries)(s.length,lines);
    let result;
    if(!lines){
     const pos=new Uint16Array(s.length+1);
     pos.set(buf.subarray(0,n),1);
     result=pos.subarray(0,n+1);
    }else result=buf.slice(0,n);
    clear(s.length);
    return result;
   }
   for(const s of Object.values(corpus)){
    if(s.length>dwords.length*2||s.length>65535)throw Error('input exceeds scratch or u16 offsets');
    for(const f of [byTwo,byFour]){
     f(s);
     if(api.characters(s.length)!==northLayout.characters(s)||api.first(s.length)!==northLayout.characters(s))throw Error('copy '+f.name+' '+s.length);
     for(let i=0;i<s.length;i++)if(buf[i]!==s.charCodeAt(i))throw Error('unit '+i);
    }
    window.getBreaks=t=>edges(t,true,true);
    if(JSON.stringify(letterFormatSource.fromText(s))!==JSON.stringify(fast.fromText(s)))throw Error('roundtrip');
   }
   const rounds=[];
   for(let r=0;r<10;r++){
    const metrics={};
    for(const [name,s] of Object.entries(corpus)){
     const n=s.length;
     const times=metrics[name]={};
     for(const [k,store] of [[ 'copy',copy],['byTwo',byTwo],['byFour',byFour]])times[k]=time(80,()=>store(s));
     times.clear=time(300,()=>clear(n));
     copy(s);
     for(const f of (r%2?['scalar','first','characters']:['characters','first','scalar']))times[f+'Core']=time(100,()=>api[f](n));
     clear(n);
     const count=f=>{copy(s);const v=api[f](n);clear(n);return v};
     const funcs={js:()=>northLayout.characters(s),scalar:()=>count('scalar'),simd:()=>count('characters'),first:()=>count('first'),packed:()=>{byTwo(s);const value=api.characters(n);clear(n);return value},unrolled:()=>{byFour(s);const value=api.characters(n);clear(n);return value}};
     if(name==='mixed'||name==='plain')Object.assign(funcs,{
      jsOffset:()=>northLayout.positions(s).length,scalarOffset:()=>edges(s,false,false).length,simdOffset:()=>edges(s,true,false).length});
     const keys=Object.keys(funcs);
     for(const k of (r%2?keys.reverse():keys))times[k]=time(70,funcs[k]);
     if(name==='many'){
      for(const key of (r%2?['js','scalar','simd']:['simd','scalar','js'])){
       window.getBreaks=t=>edges(t,key==='simd',true);
       const read=key==='js'?letterFormatSource:fast;
       times[key+'Lines']=time(18,()=>read.fromText(s).blocks.length);
      }
     }
    }
    if(r>0)rounds.push(metrics);
   }
   return {guard,rounds};
  },code.toString('base64'));
  for(const [name,values] of Object.entries(out.rounds[0])){
   const summary={};
   for(const key of Object.keys(values))summary[key]=Number(out.rounds.map(v=>v[name][key]).sort((a,b)=>a-b)[4].toFixed(6));
   console.log('MEDIAN_MS',name,JSON.stringify(summary));
  }
  out.rounds.forEach((v,i)=>console.log('ROUND',i,JSON.stringify(v)));
  console.log('guard',out.guard,browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
