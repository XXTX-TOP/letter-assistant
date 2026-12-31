'use strict';
// The registry is useful only when a real workbook and an independently
// editable document can both be produced. Never use a personal file here.
require('../hosted-only.cjs');
const assert=require('node:assert/strict');
assert.equal(process.platform,'linux');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');

async function test(page){
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/iu.test(r.url()))errors.push('unexpected external request')});
 await page.goto(pathToFileURL(resolve('dist/LetterAssistant.html')).href);
 await page.click('[data-lc-action=batch]');
 await page.locator('#bxKind').waitFor();
 const result=await page.evaluate(async()=>{
  const reg=letterBatchCatalog.list(),failed=[],blocked=[],counts={};
  const enabled=new Set(Array.from(document.querySelector('#bxKind').options).map(o=>o.value));
  const check=(ok,code)=>{if(!ok)throw Error(code)};
  check(new Set(reg.map(t=>t.id)).size===reg.length,'duplicate template ID');
  for(const [i,t] of reg.entries()){
   try{
    check(enabled.has(t.id),'missing option');
    if(t.blocked){blocked.push(t.title);continue}
    const kind=document.querySelector('#bxKind');
    kind.value=t.id;kind.dispatchEvent(new Event('change',{bubbles:true}));
    check(!document.querySelector('#bxDownload').disabled,'blank workbook disabled');
    check((document.querySelector('#bxAuto').getClientRects().length>0)===!!(t.numbered&&!t.manualOnly),'number selector');
    const blank=await letterBatchWorkbook.create(t);
    const book=await letterBatchFlow.read(t,new File([blank],'样表.xlsx'));
    check(book.meta?.id===t.id&&book.meta.title===t.title&&book.meta.version===t.version,'metadata');
    check(book.sheet.rows.length===0&&book.sheet.headers.length===t.fields.length,'example row is not data');
    check(t.fields.every((f,j)=>book.mapping[f.key]===j&&book.sheet.headers[j]===f.label),'lost, ambiguous or misnamed column');
    const values=Object.fromEntries(t.fields.map(f=>[f.key,f.example??'']));
    check(Object.values(values).every(v=>typeof v==='string'),'non-text example');
    const id='SYN-'+String(i).padStart(4,'0');
    check(values.recordId==='EXAMPLE-001','unsafe example ID');
    const old=await letterBatchRecords.plan({template:t,rows:[{line:2,values}]});
    check(old.items[0].action==='skip'&&old.items[0].reason==='example','example was submitted');
    const use={...values,recordId:id};
    const plan=await letterBatchRecords.plan({template:t,rows:[{line:2,values:use}]});
    const item=plan.items[0];
    check(item.action==='create',item.issues.join('、'));
    if(['team','meeting','Resident','form','Reports'].includes(t.mode))check(!item.docNo&&!t.numbered,'unexpected outgoing number');
    const result=await letterBatchRender.render(t,item,1,'{序号}-{标题}',i+1);
    const draft=JSON.parse(await result.draft.text());
    check(result.docx.size>800&&result.preview.trim()&&result.sha.length===64,'empty output');
    check(!result.preview.includes('EXAMPLE-')&&!result.preview.includes(id),'record keys printed as content');
    if(t.mode!=='letter'){
     const reopened=projectDocs.normalize(draft,true);
     check(reopened.kind===t.title,'round-trip template mismatch');
     if(t.mode==='general'&&draft.layout==='table'){
      const names=projectDocs.grids[draft.grid];
      for(const f of t.fields.filter(f=>/^grid/.test(f.key))){
       check(f.label==='明细·'+names[Number(f.key.slice(4))+1],'mislabelled grid column');
      }
      check(draft.rows[0][0]===values.grid0,'missing table detail');
      if(draft.grid==='approval')check(!('grid1' in values)&&!('grid2' in values)&&
        draft.rows.every(r=>!r[1]&&!r[2]),'reviewer cells must remain blank');
     }
    }else letterTools.validateDraft(draft);
    counts[t.mode]=(counts[t.mode]||0)+1;
   }catch(e){failed.push([t.title,String(e.message||e).slice(0,190)])}
  }
  return {size:reg.length,counts,blocked,failed};
 });
 console.log('Catalog and sample round-trip',result.size,JSON.stringify(result.counts),'unavailable',result.blocked);
 for(const failure of result.failed)console.error('Template check',JSON.stringify(failure));
 assert.deepEqual(errors,[]);
 assert.equal(result.size,148);
 assert.deepEqual(result.failed,[]);
 assert.deepEqual(result.blocked,[]);
 assert.equal(Object.values(result.counts).reduce((n,m)=>n+m,0),148);
}
(async()=>{
 const browser=await chromium.launch({headless:true,channel:'chrome'});
 try{await test(await browser.newPage({offline:true,viewport:{width:1360,height:900}}))}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
