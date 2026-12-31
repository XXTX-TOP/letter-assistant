'use strict';
// Optional larger synthetic check. Never run on the user's desktop or a self-hosted runner.
if(process.platform!=='linux')throw new Error('请在 GitHub 托管的 Linux 运行器上执行。');
require('../hosted-only.cjs');
const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
globalThis.crypto??=require('node:crypto').webcrypto;
require('../../src/batch/records.js');
const {plan}=globalThis.letterBatchRecords;

async function check(){
 const size=10000,series={scope:'synthetic',prefix:'T-',width:5,start:1};
 const template={id:'synthetic',version:1,series,fields:[{key:'recordId'},{key:'topic',required:true}]};
 const rows=Array.from({length:size},(_,i)=>({
  line:i+2,values:{recordId:String(i+1).padStart(5,'0'),topic:'合成'},issues:[]
 }));
 const start=performance.now();
 const first=await plan({template,rows});
 const planned=performance.now();
 const previous=first.items.map(i=>({templateId:template.id,id:i.id,hash:i.hash,docNo:i.docNo,state:'draft',manual:false}));
 assert.equal(previous.length,size);
 assert.ok(first.items.every(i=>i.action==='create'&&i.docNo===series.prefix+i.id));
 const occupied=previous.map(({templateId,id,docNo})=>({scope:series.scope,templateId,id,docNo}));
 const next=rows.slice(1).reverse().map((r,i)=>({...r,line:i+2}));
 next[0].values={...next[0].values,topic:'合成改动'};
 const retry=performance.now();
 const sync=await plan({template,rows:next,previous,occupied,complete:true});
 const end=performance.now();
 assert.equal(sync.missing.length,1);assert.equal(sync.missing[0].id,previous[0].id);
 assert.equal(sync.items.length,size-1);
 assert.ok(sync.items.every((i,n)=>i.action===(n?'keep':'update')&&i.docNo===series.prefix+i.id));
 console.log(JSON.stringify({size,createMs:Math.round(planned-start),syncMs:Math.round(end-retry),
  keep:size-2,update:1,missing:1}));
}
check().catch(error=>{console.error(error);process.exitCode=1});
