'use strict';
require('../../hosted-only.cjs');
const {execFileSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const vm=require('node:vm'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const [bin,wasm]=process.argv.slice(2);
const words=execFileSync('python3',['-B','-c',[
 'from completion_catalog import compile_general_catalog','from pathlib import Path',
 'print(compile_general_catalog(Path("data/general-office-lexicon"))["words"],end="")'
].join('\n')],{encoding:'utf8'}).split('\n');
assert.equal(words.length,4275);
const table=Array(words.length+1).fill(0);
for(const [i,w] of words.entries()){
 table[i]=table.length;
 assert.match(w,/^[\u3400-\u9fff]{2,8}$/);
 for(let j=0;j<w.length;j++)table.push(w.charCodeAt(j));
}
table[words.length]=table.length;
function load(path){
 const api=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path))).exports;
 assert.ok(api.word_capacity()>=table.length);
 new Uint16Array(api.memory.buffer,api.input()+2*api.capacity(),table.length).set(table);
 api.build_index(0,words.length);
 return (...args)=>api.lookup(words.length,...args,0);
}
const shipped=load('src/rust/document.wasm'),test=load(wasm);
const source=readFileSync('src/general-office-lexicon.js','utf8');
const range=vm.runInNewContext(source.replace(' function create(data){',' return jsRange; function create(data){')+'\nletterGeneralOfficeLexicon;');
const cases=new Set(['一个词','一二三四五六七八','龘龘龘']);
for(const w of words){
 for(let n=2;n<=w.length;n++){
  const prefix=w.slice(0,n);
  for(const head of ['','甲','现场核实','刚刚查验发现']){
   const tail=(head+prefix).slice(-8);
   if(tail.length>=3)cases.add(tail);
  }
 }
}
const out=[];let exact=0,prefixes=0,absent=0;
for(const tail of cases){
 const ref=range(words,tail);
 const expected=ref<=0?ref:(ref.length<<28)|(ref.end<<14)|ref.start;
 const args=[tail.length];
 for(let i=0;i<8;i+=2)args.push((tail.charCodeAt(i)|(tail.charCodeAt(i+1)<<16))>>>0);
 assert.equal(test(...args),expected);
 assert.equal(shipped(...args),expected);
 if(expected<0)exact++;else if(expected===0)absent++;else prefixes++;
 out.push([...args,expected].join(' '));
}
const input=[[words.length,table.length,out.length].join(' '),table.join(' '),...out].join('\n')+'\n';
assert.equal(+execFileSync(bin,[],{input,encoding:'utf8'}),cases.size);
console.log('PORTABLE '+JSON.stringify({rows:words.length,units:table.length,
 samples:cases.size,exact,prefixes,absent,invalid:12,
 reference:createHash('sha256').update(input).digest('hex')}));
