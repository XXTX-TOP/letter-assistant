'use strict';
// Single-ID replay: real plan, ledger callbacks, ZIP and save bridge. Storage,
// renderer output and the native cancellation response are synthetic.
const assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path'),fs=require('node:fs');
const db={heads:new Map(),claims:new Map(),versions:new Map()};
const key=JSON.stringify;
let writes=0,renders=0;
async function transaction(names,body,mode){
 const stores=mode==='readwrite'?structuredClone(db):db;
 function store(name){
  const table=stores[name],all=()=>Array.from(table.values());
  function put(v,add){
   assert.equal(mode,'readwrite');
   const k=key(name==='claims'?v.key:name==='heads'?[v.templateId,v.id]:[v.templateId,v.id,v.version]);
   if(add)assert.ok(!table.has(k));
   table.set(k,structuredClone(v));
  }
  const rows=t=>all().filter(h=>h.templateId===t);
  return {put:v=>put(v,false),add:v=>put(v,true),get:k=>table.get(key(k)),getAll:()=>all().filter(c=>c.docNo),
   index:()=>({getAll:rows,getAllKeys:t=>rows(t).map(h=>[t,h.id]),openKeyCursor:()=>null})};
 }
 let value;
 const done=v=>{value=v};
 body(store,(result,next=done)=>next(result),done);
 if(mode==='readwrite'){writes++;Object.assign(db,stores)}
 return structuredClone(value);
}
function open(){
 const wire={postMessage:async x=>{assert.equal(x.op,'beginCopy');return {cancelled:true}}};
 const ctx=vm.createContext({Blob,crypto,DOMException,TextEncoder,Uint8Array,DataView,setTimeout,
  window:{webkit:{messageHandlers:{fileStream:wire}}},activeSaves:0,
  filing:{transaction,flush:async()=>{},watchMetadata(){},metadataEpoch:1},
  letterBatchCatalog:{prepare(){}},dispatchRules:{numberKey:s=>s},documentCheck:{recentNumbers:()=>[]},
  IDBKeyRange:{upperBound:()=>null}});
 const load=name=>vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../../src',name+'.js'),'utf8'),ctx,{filename:name});
 for(const name of ['docx','batch/sheet-writer','batch/render','batch/records','batch/ledger','save-client'])load(name);
 const {fingerprint}=ctx.letterBatchRender;
 ctx.letterBatchRender={fingerprint,async render(t,item,v){
  renders++;
  const docx=new Blob([item.docNo,item.values.body]),draft=new Blob([JSON.stringify(item.values)]);
  return {docx,draft,root:'synthetic-v'+v,bytes:docx.size,sha:await fingerprint(docx)};
 }};
 load('batch/pipeline');
 return ctx;
}
const t={id:'synthetic',version:'1',title:'合成通知',mode:'general',numbered:true,
 fields:['recordId','docNo','body'].map(key=>({key,label:key,required:true}))};
function plan(app,body){
 const flow=app.letterBatchFlow,headers=t.fields.map(f=>f.label);
 return flow.plan(t,{headers,rows:[{line:7,cells:['0001','',body],issues:[]}]},
  flow.autoMap(t,headers),{series:{prefix:'TEST-',start:1,width:3}});
}
async function main(){
 const a=open(),flow=a.letterBatchFlow;
 const first=await plan(a,'原稿');
 assert.equal((await flow.run(first)).completed,1);
 const initial=await flow.bundle(first,flow.chunks(first)[0]);
 const edit=await plan(a,'修订');
 assert.equal(edit.items[0].action,'update');
 assert.equal((await flow.run(edit)).completed,1);
 const zip=await flow.bundle(edit,flow.chunks(edit)[0]);
 await assert.rejects(a.saveWorkbenchCopy(zip,'sample.zip'),{name:'AbortError'});
 assert.equal(a.activeSaves,0);
 const b=open(),F=b.letterBatchFlow;
 const {previous:[head],claims}=await b.letterBatchLedger.snapshot(t);
 assert.equal(head.version,2);
 assert.equal(head.docNo,'TEST-001');
 assert.equal(claims.length,1);
 const again=await plan(b,'修订');
 assert.equal(again.items[0].action,'keep');
 const kept=await F.bundle(again,F.chunks(again,true)[0]);
 const sha=b.letterBatchRender.fingerprint;
 const original=await sha(zip);
 assert.notEqual(await sha(kept),original,'a new comparison has its own report');
 console.log('cancel -> reopened',head.docNo,'v'+head.version,'keep, new comparison has different manifest');
 const recovered=await F.recover(t,head);
 assert.equal(recovered.original,true);
 assert.equal(await sha(recovered.zip),original);
 assert.equal(recovered.manifest.batchId,edit.stamp);
 assert.equal(recovered.manifest.rows[0].line,7);
 assert.equal(recovered.manifest.rows[0].action,'update');
 assert.equal(await sha((await F.recover(t,head,1)).zip),await sha(initial));
 await assert.rejects(F.recover(t,head,0),/历史版本/);
 await assert.rejects(F.recover({...t,id:'different'},head),/另一模板/);
 await assert.rejects(F.recover(t,head,1,AbortSignal.abort()),{name:'AbortError'});
 // Missing provenance (older installations) or another row's data must
 // never produce a report claiming to describe the complete original batch.
 const v1=db.versions.get(key([t.id,head.id,1]));
 for(const delivery of [undefined,{...v1.delivery,single:false},{...v1.delivery,line:NaN}]){
  v1.delivery=delivery;
  const copy=await F.recover(t,head,1);
  assert.equal(copy.original,false);
  assert.equal(copy.manifest.format,'letter-batch/recovery-v1');
  assert.equal(copy.manifest.included.length,1);
  assert.equal(copy.manifest.docNo,'TEST-001');
  assert.equal(copy.manifest.included[0].version,1);
  assert.equal(copy.manifest.included[0].draftSha256,await sha(v1.draft));
 }
 v1.filename='../draft.docx';
 await assert.rejects(F.recover(t,head,1),/文件名/);
 v1.filename='synthetic-v1.docx';v1.draft=new Blob(['changed']);
 await assert.rejects(F.recover(t,head,1),/本机文件与记录不一致/);
 assert.equal(writes,2);assert.equal(renders,2);
 console.log('PASS identical ZIP',original,'writes='+writes,'renders='+renders,'numberClaims='+claims.length);
}
main().catch(e=>{console.error(e);process.exitCode=1});
