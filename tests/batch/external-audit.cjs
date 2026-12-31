'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {File}=require('node:buffer');
const hosted=process.argv.includes('--hosted');
if(hosted){
 assert.equal(process.platform,'linux');
 require('../hosted-only.cjs');
}
require('../../src/batch/catalog.js');
require('../../src/batch/render.js');
require('../../src/batch/external-audit.js');
const {scan}=letterBatchExternalAudit;
const template=Object.freeze({id:'synthetic/template'});
const original='SYNTHETIC-A';
const sha=createHash('sha256').update(original).digest('hex');
const head=Object.freeze({id:'A',templateId:template.id,filename:'RÉSUMÉ-v1.docx',
 sha,bytes:original.length,hash:'0'.repeat(64),manual:true,token:'synthetic'});
async function main(){
 // One synthetic byte stream, deliberately not a valid archive. The scanner only hashes.
 const file=new File([original],'Re\u0301sume\u0301-v1.DOCX');
 const progress=[];
 const result=await scan(template,Object.freeze([head]),{length:1,item:i=>i===0?file:null},
  {progress:p=>progress.push(p)});
 assert.deepEqual(result.items,[{head,status:'same',index:0,filename:file.name}]);
 assert.deepEqual(result.unmatched,[]);
 assert.deepEqual(progress,[{completed:1,total:1}]);
 assert.ok(result.warnings.length);
 assert.ok(!JSON.stringify(result).includes(original));
 console.log('PASS single synthetic file: real SHA-256, NFC/case, frozen manual head, progress');
 if(!hosted)return;

 const renamed=new File([original],'other.docx');
 const other={...head,id:'B',filename:'B.docx'};
 const bad={name:head.filename,size:10,arrayBuffer:async()=>{throw Error('read error')}};
 let attempted=false;
 const large={...bad,size:120*1024*1024+1,arrayBuffer:async()=>{attempted=true}};
 async function statuses(heads,files,expected,extra=[]){
  const {items,unmatched}=await scan(template,heads,files);
  assert.deepEqual(items.map(x=>x.status),expected);
  assert.deepEqual(unmatched.map(x=>x.status),extra);
 }
 await statuses([head],[new File(['SYNTHETIC-B'],head.filename)],['changed']);
 await statuses([head],[renamed],['renamed'],['renamed']);
 await statuses([head,other],[renamed],['ambiguous','ambiguous'],['unmatched']);
 await statuses([head],[file,new File([original],head.filename)],['ambiguous'],['ambiguous','ambiguous']);
 await statuses([head,{...other,filename:file.name}],[file],['ambiguous','ambiguous'],['ambiguous']);
 await statuses([head],[renamed,new File([original],'third.docx')],['ambiguous'],['unmatched','unmatched']);
 await statuses([head],[new File([original],'other.docm')],['missing'],['unsupported']);
 await statuses([head],[bad],['unreadable']);
 await statuses([head],[large],['tooLarge']);
 assert.equal(attempted,false);
 await statuses([{...head,sha:null}],[file],['unverifiable']);
 await statuses([{...head,bytes:1}],[file],['unverifiable']);
 await assert.rejects(scan(template,[{...head,templateId:'other'}],[file]),TypeError);
 const controller=new AbortController();
 const counts=[];
 await assert.rejects(scan(template,[head],[file,large],{signal:controller.signal,
  progress:({completed})=>{counts.push(completed);controller.abort()}}),{name:'AbortError'});
 assert.deepEqual(counts,[1]);
 const stop=new AbortController();
 await assert.rejects(scan(template,[head],[{...bad,arrayBuffer:async()=>{
  stop.abort();throw Error('read stopped');
 }}],{signal:stop.signal}),{name:'AbortError'});
 console.log('PASS hosted external audit boundaries');
}
main().catch(error=>{console.error(error);process.exitCode=1});
