'use strict';
// No user data: compile the same public catalogues as the actual build.
require('../hosted-only.cjs');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const source=name=>fs.readFileSync('src/'+name,'utf8');
const bytes=fs.readFileSync('src/rust/document.wasm');
const payload=source('document-core.js').replace('%%DOCUMENT_WASM%%',bytes.toString('base64'))
 .replace('%%DOCUMENT_DIGEST%%',crypto.createHash('sha256').update(bytes).digest('hex'));
const [compiled,office]=JSON.parse(execFileSync('python3',['-B','-c',[
 'from pathlib import Path','import json',
 'from completion_catalog import compile_catalog, compile_general_catalog, compile_original',
 'p=Path("data")',
 's=compile_catalog(p/"professional-phrases.v1.json",p/"engineering-terms.v1.json")',
 'g=compile_general_catalog(p/"general-office-lexicon")',
 'print(json.dumps([s,compile_original(p/"original-completion.v1.json",g,s)]))'
].join('\n')],{encoding:'utf8'}));
const script=[source('layout.js').replace("'%%PRINT_RULES%%'",()=>source('print-rules.json')),
 source('phrase-index.js'),source('general-office-lexicon.js'),source('professional-word-candidates.js'),
 source('original-office-completion.js').replace('/* ORIGINAL_COMPLETION_PACKED_V2 */ null',()=>JSON.stringify(office)),
 source('completion-policy.js').replace('/* PROFESSIONAL_PHRASES_V1 */ null',()=>JSON.stringify(compiled))
 .replace('Object.freeze({hasKind,eligible','Object.freeze({index,hasKind,eligible'),
 '({layout:northLayout,office:letterOriginalOfficeCompletion,policy:letterCompletionPolicy})'].join('\n');
const js=vm.runInNewContext(script);
const calls={},instances=[],traps=new Set();
const wasm={Module:WebAssembly.Module,compile:WebAssembly.compile,Instance:class{
 constructor(m){
  const e=new WebAssembly.Instance(m).exports;
  instances.push(e);
  this.exports={...e};
  for(const key of ['phrase','sentence','lookup','edit_window','title_lines','scalar_blocks']){
   this.exports[key]=(...args)=>{
    calls[key]=(calls[key]||0)+1;
    if(traps.has(key))throw Error('injected failure');
    return e[key](...args);
   };
  }
 }
}};
const env=vm.createContext({WebAssembly:wasm,Uint16Array,Uint32Array,Uint8Array,crypto:crypto.webcrypto,
 from64:s=>Buffer.from(s,'base64'),requestIdleCallback:setImmediate});
const rs=vm.runInContext(payload+'\n'+script,env);
const core=vm.runInContext('letterDocumentCore',env);
const same=(x,y,what)=>assert.equal(JSON.stringify(x),JSON.stringify(y),what);
function clean(){
 assert.equal(instances.length,1);
 const a=instances[0];
 assert(new Uint8Array(a.memory.buffer,a.input(),a.capacity()*2).every(b=>!b));
}
async function check(){
 await core.prepare();
 const phrase=rs.policy.index(),ref=js.policy.index();
 const kinds=['函','请示','报告','通知','纪要'];
 // Check actual code-to-kind table instead of assuming enumeration order.
 const names=vm.runInNewContext(source('original-office-completion.js').match(/const codes=Object.freeze\(([^;]+)\);/)[1].replace(/^(.+)$/,'($1)'));
 const group=Object.fromEntries(Object.keys(names).map(k=>[names[k],k]));
 rs.office.matchPhrase('函','请协助核实相关');
 await new Promise(r=>setImmediate(()=>setImmediate(r)));
 let samples=0;
 function checkOffice(kind,line){
  same(rs.office.matchPhrase(kind,line),js.office.matchPhrase(kind,line),kind+' phrase '+line);
  same(rs.office.resolve(kind,line,true),js.office.resolve(kind,line,true),kind+' word '+line);
  samples++;
 }
 for(let i=0;i<office.wordCount;i++){
  const word=office.wordTable.slice(i*8,i*8+8).trimEnd();
  for(let n=3;n<=word.length;n++)checkOffice('工作联系函','核对'+word.slice(0,n));
 }
 for(let i=0;i<office.phraseRecordCount;i++){
  const record=office.phraseTable.slice(i*33,i*33+33).trimEnd(),kind=group[record[0]];
  assert(kind);
  for(let n=5;n<record.length;n++){
   const line=record.slice(1,1+n);
   for(const prefix of ['','核对，','并','甲'.repeat(50)+'。'])checkOffice(kind,prefix+line);
  }
 }
 for(const [,text,allowed] of compiled.rows)for(const kind of allowed)for(let i=3;i<=text.length;i++){
  for(const prefix of ['','核对，']){
   const line=prefix+text.slice(0,i);
   same(phrase.findMatch(kind,line),ref.findMatch(kind,line),'professional '+line);
   samples++;
  }
 }
 for(const kind of kinds)for(const line of ['请协助核实相关情况。','账号消防联动控制','姓名','手机号','一台','🌲','设备，测试',''])checkOffice(kind,line);
 assert(calls.sentence>1000&&calls.phrase>1000&&calls.lookup>500);
 clean();
 const row=i=>Math.floor(i/24);
 let windows=0,titles=0;
 for(const size of [95,96,97,145,512,1999,2000,2001]){
  for(const extra of ['','，','\ud800','𠀀','\u4dbf','\u4dc0','a','\u0301']){
   const old='示'.repeat(size-extra.length)+extra;
   for(const at of [0,1,23,24,25,49,size-1,size])for(const added of ['','文','字样','，','。','𠀀','甲'.repeat(24),'乙'.repeat(25)]){
    const text=old.slice(0,at)+added+old.slice(at+1);
    for(const hint of [null,{left:0,end:24}]){
     same(rs.layout.lineWindow(old,text,row,hint),js.layout.lineWindow(old,text,row,hint),'edit '+[size,at,added]);
     windows++;
    }
   }
  }
 }
 for(const topic of ['关于进一步加强设备管理工作及整改要求','园区设备维护（工作）通知、《关于项目》“设备”','有，。关《》施工管理','不应拆分𠀀','甲'.repeat(4097)]){
  for(let size=4;size<=46;size++)for(let repeat=1;repeat<=5;repeat++){
   const geo={width:size*280};
   same(rs.layout.title(topic.repeat(repeat),geo),js.layout.title(topic.repeat(repeat),geo),'title '+size);
   titles++;
  }
 }
 assert(calls.edit_window>100&&calls.title_lines>100);
 let offsets=0;
 for(const size of [1023,1024,16383,16384,16385,28671,28672,28673,42000,57344,65534,65535,65536]){
  for(const unit of ['甲𠀀字','𠮷','甲'.repeat(15)+'𠮷','\ud800a\udc00𠮷','字'.repeat(16383)+'𠮷','字'.repeat(28671)+'𠮷']){
   const str=unit.repeat(Math.ceil(size/unit.length)).slice(0,size);
   const a=rs.layout.cursor(str),b=js.layout.cursor(str);
   assert.equal(a.count,b.count);
   for(let i=0;i<=b.count;i++){assert.equal(a.at(i),b.at(i));offsets++}
  }
 }
 assert(calls.scalar_blocks>20);
 const prior=calls.scalar_blocks;
 const complex=rs.layout.cursor('👩‍🎓é'.repeat(400));
 assert.equal(complex.count,800);
 assert.equal(calls.scalar_blocks,prior);
 console.log('PASS packed scalar offsets',offsets);
 clean();
 for(const key of ['sentence','phrase','edit_window'])traps.add(key);
 checkOffice('函','现就有关事项函告');
 same(phrase.findMatch('函','烦请贵单位协助核实'),ref.findMatch('函','烦请贵单位协助核实'),'rebuild');
 same(rs.layout.lineWindow('甲'.repeat(120),'甲'.repeat(119)+'乙',row),js.layout.lineWindow('甲'.repeat(120),'甲'.repeat(119)+'乙',row),'trap');
 clean();
 console.log('PASS differential public inputs',samples,'edit windows',windows,'titles',titles,'native calls',JSON.stringify(calls));
}
check().catch(e=>{console.error(e);process.exitCode=1});
