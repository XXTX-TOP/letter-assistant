'use strict';
// One small metadata-only ledger. Count stringified projections separately
// from bridge traffic. Keep the second snapshot that detects concurrent edits.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const R=require('../src/register.js');
const id=n=>n.toString(16).padStart(32,'0');
const rows=['复核甲','复核乙','维修计划','抄表记录','消防测试','排班𠀀'].map((title,i)=>({
 id:id(6-i),title,number:['016','026','026','036','046','056'][i],
 project:i%2?'虚构项目甲':'虚构项目乙',recipient:'虚构接收单位',issuer:'虚构发文单位',date:'2026-12-25'
}));
const sizes=[],calls=[];
const F=vm.runInNewContext(fs.readFileSync(require.resolve('../src/filing-sqlite.js'),'utf8')+'\nfilingSQLite',{
 JSON:{stringify(value){const out=JSON.stringify(value);if(Array.isArray(value))sizes.push(Buffer.byteLength(out));return out}}
});
let generation,records,serial=0;
const bridge=F.create({normalize:R.projectKey,numberKey:R.numberKey,nonce:()=>'01234567-89ab-cdef-0123-'+String(++serial).padStart(12,'0'),
 send:async req=>{
  calls.push(req.op);
  if(req.op==='replace'){generation=req.generation;records=req.rows;return {version:1,generation}}
  if(req.op==='clear'){generation=null;records=null;return {version:1}}
  assert.equal(req.generation,generation);
  return {version:1,generation,ids:F.fallback(records,req.query,x=>x,req.mode)};
 }});
const project=items=>F.projection(items,R.numberKey);
module.exports=rows;
if(require.main===module)(async()=>{
 const run=items=>bridge.run(items,'026',()=>true,'number');
 const cold=await run(rows);
 assert(F.same(cold.projection,project(rows)));
 const warm=await run([...rows].reverse());
 assert(F.same(warm.projection,project(rows)));
 assert.deepEqual(Array.from(warm.ids),[id(4),id(5)]);
 assert.deepEqual(calls,['replace','search','search']);
 console.log({rows:rows.length,serializedProjections:sizes.length,utf8Bytes:sizes.reduce((a,b)=>a+b,0)});
 assert.deepEqual(sizes,[]);
 const before=warm.projection;
 // Two independent IDB reads, in archive order. An unchanged reply must
 // still be checked, but should not have to build and sort another index.
 let normalizations=0;
 const verify=(source,latest,p=before)=>{
  const normalize=v=>{normalizations++;return R.numberKey(v)};
  return F.recheck(source,latest,p,normalize);
 };
 const again=rows.map(r=>({...r,get body(){throw Error('private body')}}));
 assert(verify(rows,again));
 console.log({secondReadRows:again.length,normalizations});
 assert.equal(normalizations,0);
 assert(!verify(rows,again,null));
 assert(!verify(rows,again.slice(1)));
 assert(!verify(rows,[...again.slice(1),again[1]]));
 assert(verify(rows,[...again].reverse()),'different order is still equivalent');
 assert(verify(rows,rows.map(r=>({...r,number:' '+r.number+' '}))));
 const alias=rows.map(r=>({...r}));
 alias[0].title='其他事项';
 assert(!verify(alias,alias),'mutable aliases cannot be treated as fresh snapshots');
 assert(!verify(alias,alias.slice()));
 assert(!F.same(null,null));
 assert(!F.same(before,project(rows.slice(1))));
 assert(!F.same(before,project([...rows,rows[0]])));
 for(const k of ['id','title','number','project','recipient','issuer','date']){
  const changed=rows.map(r=>({...r}));changed[0][k]=k==='id'?id(9):'变化';
  assert(!F.same(before,project(changed)),k);
  assert(!verify(rows,changed),k);
 }
 const latest=await run(rows.filter(r=>r.id!==id(5)));
 assert.deepEqual(Array.from(latest.ids),[id(4)]);
 assert.deepEqual(calls.slice(-2),['replace','search']);
 await bridge.clear();
 assert.equal(records,null);
})().catch(e=>{console.error(e);process.exitCode=1});
