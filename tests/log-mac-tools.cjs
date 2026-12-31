// No WebKit, user files or OS panels. Exercise the same fixed numeric
// protocol at the editor and the isolated reader boundary.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=file=>fs.readFileSync(file,'utf8');
const noop=()=>{},secret='LA_PRIVATE_OFD_FILE';
const alive={addEventListener:noop,removeEventListener:noop};
const ctx=vm.createContext({navigator:{platform:'MacIntel'},window:alive,document:alive,performance,
 $:()=>alive,previewSync:{request:noop},setTimeout:()=>1,clearTimeout:noop,cancelAnimationFrame:noop});
for(const file of ['diagnostics','log-trace'])vm.runInContext(read('src/'+file+'.js'),ctx);
const {letterLog:log,letterToolReceipt:send}=ctx;
const symbols=['ocr','voice','pdf','ofd','text','speechAssets'];
const ops=['LOCAL_OCR','LOCAL_VOICE','LOCAL_PDF','LOCAL_OFD','LOCAL_TEXT','VOICE_ASSETS'];
const main=read('packaging/main.swift');
assert(main.includes("filing.finishPDF(false);globalThis.letterLog?.measure?.('PDF','chooseFile')?.('PDF_CANCEL')"));
assert(main.includes('case '+symbols.join(', ')));
for(const s of symbols)assert(main.includes('=toolSink(.'+s+')'));
const labels=JSON.parse(main.match(/let labels=(\["start"[\s\S]+?\])/)[1]);
assert.deepEqual(labels,['start','ok','cancel','read','invalid','decode','recognize','unavailable','limit',
 'empty','review','timeout','picker','resource','busy','render']);
const signal=(n,op,us=-1)=>send(n,labels.indexOf(op),us);
signal(0,'start');signal(0,'ok',15000);
assert(!log.events().some(e=>e.code.startsWith('LOCAL')));
log.configure(1,'本机工具');
for(const [index,op] of ops.entries()){
 for(const [label,kind] of [['ok','OK'],['cancel','CANCEL'],['read','FAIL'],['picker','CANCEL']]){
  if(label!=='picker')signal(index,'start');
  signal(index,label,label==='picker'?-1:15250);
  const end=log.report().events.at(-1);
  assert.equal(end.code,op+'_'+kind);
  assert(end.trace);
  assert.equal(end.ms,label==='picker'?0:15.25);
  const n=log.events().length;
  signal(index,'ok',246);assert.equal(log.report().events.length,n);
 }
 assert.equal(log.stats().find(x=>x.name===op+'_CANCEL').count,1);
}
const n=log.events().length;
for(const args of [[0,0,secret],[0,secret,0],[secret,1,1],[-1,0,-1],[6,1,5],[0,35,1],[2,3,600000001]])send(...args);
assert.equal(log.report().events.length,n);
assert(!JSON.stringify(log.report()).includes(secret));
const source=read('packaging/OFDReader.swift');
assert(!/WKScriptMessageHandler|userContentController|messageHandlers|\.persistent\(/.test(source));
assert(source.includes('.nonPersistent()'));
const snippet=source.match(/web\.callAsyncJavaScript\("""([\s\S]+?)""",arguments:\[:\],in:nil,in:\.defaultClient/)[1];
assert(!/innerHTML|textContent|\.value|\.files|window\./.test(snippet));
const reader=read('packaging/ofd/reader.js');
const nodes=new Map();
function get(id){
 if(!nodes.has(id))nodes.set(id,{dataset:{},addEventListener(event,fn){this[event]=fn}});
 return nodes.get(id);
}
const view=vm.createContext({TextDecoder,document:{getElementById:get}});
vm.runInContext(reader,view);
const file=get('file');
function witness(){
 return vm.runInNewContext('(async()=>{'+snippet+'})()',{setTimeout:()=>1,clearTimeout:noop,
  document:{getElementById:get},MutationObserver:class{observe(){}disconnect(){}}});
}
(async()=>{
 for(const [fixture,expected,signalCode] of [
   [{name:secret},'invalid',3],
   [{name:secret+'.ofd',size:5,arrayBuffer:()=>Promise.reject(Error(secret))},'read',2],
   [{name:secret+'.ofd',size:5,arrayBuffer:()=>new ArrayBuffer(5)},'invalid',3]
 ]){
  file.click();assert.equal(file.dataset.readResult,undefined);
  file.files=[fixture];file.change();await new Promise(r=>setImmediate(r));
  assert.equal(file.dataset.readResult,expected);
  assert.equal(await witness(),signalCode);
  assert(!JSON.stringify(file.dataset).includes(secret));
 }
 // Renderer outcomes are simulated; no renderer, fonts or files are needed.
 for(const [i,code] of ['ok','review','read','invalid','decode','render'].entries()){
  file.dataset.readResult=code;assert.equal(await witness(),i);
 }
 signal(2,'start');await log.clear();signal(2,'ok',120);
 assert.equal(log.report().events.length,0);
 console.log('PASS 6 tool protocols × 4 outcomes, no duplicate result, clear, OFD read failures and isolated numeric observer');
})().catch(e=>{console.error(e);process.exitCode=1});
