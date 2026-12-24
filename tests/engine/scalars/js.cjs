'use strict';
require('../../hosted-only.cjs');
const fs=require('node:fs'), assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {characters}=require('../../../src/layout.js');
const dir=process.argv[2], method=process.argv[3], report=[];
const start=performance.now();
let prepare;
if(method==='js'){
 prepare=text=>()=>characters(text);
}else if(method==='js-fast'){
 const special=/\s|[\ud800-\udbff]/;
 prepare=text=>()=>special.test(text)?characters(text):text.length;
}else{
 const mod=new WebAssembly.Module(fs.readFileSync(dir+'/'+method+'.wasm'));
 const {memory,count_units}=new WebAssembly.Instance(mod,{}).exports;
 // Reserve independent pages after the module's initial data and stack.
 const p=memory.grow(32)*65536;
 const space=new Uint16Array(memory.buffer,p,1048576);
 prepare=text=>{
  const buf=Buffer.from(text,'utf16le');
  const src=new Uint16Array(buf.buffer,buf.byteOffset,text.length);
  const dst=space.subarray(0,text.length);
  dst.set(src);
  return {call:()=>count_units(p,text.length),copy:()=>dst.set(src),
          marshal:()=>new Uint8Array(memory.buffer,p,text.length*2).set(Buffer.from(text,'utf16le'))};
 };
}
const loadMs=performance.now()-start;
for(const test of JSON.parse(fs.readFileSync(dir+'/sizes.json','utf8'))){
 const text=fs.readFileSync(dir+'/'+test.name,'utf16le');
 const task=prepare(text),call=typeof task==='function'?task:task.call;
 const time=fn=>{
  const values=[],cpu=process.cpuUsage();
  for(let k=0;k<101;k++){
   const start=performance.now();
   const out=fn();
   values.push((performance.now()-start)*1000);
   if(fn===call)assert.equal(out,test.count);
  }
  const use=process.cpuUsage(cpu);
  values.sort((a,b)=>a-b);
  return {p50:values[50],p95:values[95],p99:values[99],cpuUs:use.user+use.system};
 };
 report.push({name:test.name,compute:time(call),copy:task.copy?time(task.copy):null,
              marshal:task.marshal?time(task.marshal):null});
}
console.log(JSON.stringify({method,loadMs,report,maxRssBytes:process.resourceUsage().maxRSS*1024}));
