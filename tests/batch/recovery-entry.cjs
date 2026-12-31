// One local UI boundary. No browser, real document or persistent database.
'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const {webcrypto:crypto} = require('node:crypto');
const source = name => readFileSync(__dirname + '/../../src/batch/' + name + '.js','utf8');
const fingerprint = async b => Buffer.from(await crypto.subtle.digest('SHA-256',await b.arrayBuffer())).toString('hex');
const t = {id:'synthetic',mode:'letter',title:'合成',version:'1',fields:[]};
const versions = new Map(), controls = [];
const ctx = vm.createContext({Blob,letterBatchCatalog:{},letterBatchRender:{fingerprint},
 letterBatchWorkbook:{zip:files=>files},filing:{async transaction(stores,body,mode){
  assert.equal(mode,'readonly');
  assert.equal(stores.join(','),'versions');
  let result;
  body(()=>({get:key=>versions.get(JSON.stringify(key))}),value=>{result=value});
  return result;
 }}});
for(const name of ['ledger','pipeline'])vm.runInContext(source(name),ctx);
const L=ctx.letterBatchLedger,F=ctx.letterBatchFlow;
async function saved(id,version,docNo){
 const docx=new Blob([id,version,docNo]),draft=new Blob(['draft',id,version]);
 const head={id,templateId:t.id,templateVersion:'1',version,docNo,stamp:'s'+version,
  sha:await fingerprint(docx),hash:id+version,filename:id+version+'.docx',state:'draft'};
 versions.set(JSON.stringify([t.id,id,version]),{...head,docx,draft,draftSha:await fingerprint(draft)});
 return head;
}
(async()=>{
 const a=await saved('A',1,'S-001'),b=await saved('B',1,'S-002'),current=await saved('A',2,a.docNo);
 // Inject a storage fault, not a cancelled file picker. Only the current draft is unreadable.
 versions.get(JSON.stringify([t.id,'A',2])).draft=new Blob(['bad']);
 await assert.rejects(L.files(current),/本机文件与记录不一致/);
 assert.equal((await F.recover(t,current,1)).manifest.included[0].wordSha256,a.sha);
 assert.equal((await F.recover(t,b)).manifest.docNo,b.docNo);
 // Run the real details handler with just the controls needed for a history row.
 const code=source('dialog'),from=code.indexOf('async function details(row)'),to=code.indexOf('function present(',from);
 assert.ok(from>=0 && to>from);
 const panel={append:(...nodes)=>controls.push(...nodes)};
 Object.assign(ctx,{t,L,F,mode:'history',x:()=>panel,clearDetails:()=>{},hide:()=>{},info:()=>'',ui:s=>s,
  el:()=>({setAttribute(){}}),action:(label,click)=>({label,click}),
  option:(el,label,value)=>{el.value??=String(value)},grid:()=>()=>{},headings:()=>[],status:s=>s});
 const details=vm.runInContext('('+code.slice(from,to).trim()+')',ctx);
 const recovered=[];
 ctx.recover=(head,selector)=>F.recover(t,head,Number(selector.value)).then(pack=>recovered.push(pack.manifest));
 await assert.rejects(details({id:'A',action:'keep',previous:current}),/本机文件与记录不一致/);
 assert.ok(controls.some(c=>c.label==='取回所选版本文件包'),
  'A v1 passes integrity checks but its history control is missing after A v2 failed');
 assert.deepEqual(controls.filter(c=>c.label).map(c=>c.label),['收起','取回所选版本文件包','取回历史版本']);
 assert.equal(recovered.length,0,'recovery requires an explicit request');
 const older=controls.find(c=>c.label==='取回所选版本文件包');
 await older.click();
 assert.equal(recovered[0].included[0].wordSha256,a.sha);
 assert.equal(recovered[0].docNo,'S-001');
 versions.get(JSON.stringify([t.id,'A',1])).docx=new Blob(['also bad']);
 await assert.rejects(older.click(),/本机文件与记录不一致/);
 assert.equal(recovered.length,1);
 assert.equal((await F.recover(t,b)).manifest.docNo,'S-002');
 console.log('PASS unreadable latest copy: explicit prior recovery with fresh validation, no substitution, second ID intact');
})().catch(e=>{console.error(e);process.exitCode=1});
