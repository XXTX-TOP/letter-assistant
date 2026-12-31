'use strict';
// Small, synthetic-only core contract; no filesystem or private archive.
const assert=require('node:assert/strict'),R=require('../src/register.js'),F=require('../src/filing-sqlite.js');
const id=n=>n.toString(16).padStart(32,'0');
const row=(n,title,number,project,kind='工作联系函',family=id(n))=>({...R.extract({kind,title,number,to:'虚构单位',issuer:'虚构发文单位',date:'2026-12-25',job:{project}}),id:id(n),family,kind,title,number,project,created:'2026-12-25T09:00',mode:'generated',path:'/private/forbidden',sha:'secret',body:'secret'});
const rows=[row(1,'公变协调函','026','虚构甲'),row(2,'公变协调函修订','026','虚构甲','工作联系函',id(1)),row(3,'工程排班工作安排','','虚构甲','工作计划'),row(4,'公变协调函','026','虚构乙'),row(5,"文字%_及引号'",'乙号','虚构乙')];
const norm=R.projectKey, p=F.projection(rows,norm);
assert.equal(p.length,5);assert.deepEqual(Object.keys(p[0]).sort(),['date','id','issuer','number','project','recipient','title']);
assert.deepEqual(F.fallback(rows,'公',norm),[id(1),id(2),id(4)]);
assert.deepEqual(F.fallback(rows,'公变',norm),[id(1),id(2),id(4)]);
assert.deepEqual(F.fallback(rows,'排班',norm),[id(3)]);
assert.deepEqual(F.fallback(rows,'026',norm,'number'),[id(1),id(2),id(4)]);
assert.deepEqual(F.fallback(rows,'026',norm),rows.map(r=>r.id));
assert.deepEqual(F.fallback(rows,'',norm,'number'),[]);
assert.deepEqual(F.fallback(rows,'%_',norm),[id(5)]);
assert.deepEqual(F.fallback(rows,"' OR 1=1 --",norm),[]);
assert.equal(F.projection([rows[0],rows[0]],norm),null);
assert.equal(F.projection([{...rows[0],id:'not-id'}],norm),null);
{
 const fresh=rows.map(r=>({...r,get body(){throw Error('forbidden')}}));
 assert(F.recheck(rows,fresh,p,()=>{throw Error('redundant normalization')}));
 assert(F.recheck(rows,[...fresh].reverse(),p,norm));
 for(const k of ['id','title','number','project','recipient','issuer','date']){
  const changed=rows.map(r=>({...r}));
  changed[0][k]=k==='id'?id(101):'另一个值';
  assert(!F.recheck(rows,changed,p,norm),k);
  assert(!F.recheck(changed,changed,p,norm),k);
 }
 assert(!F.recheck(rows,fresh,null,norm));
}
const catalog=R.catalog(rows);
const today='2026-12-25';const exact=new Set(F.fallback(rows,'026',norm,'number'));
assert.deepEqual(catalog.list({scope:'letters',q:'',project:'虚构甲'},today).filter(x=>exact.has(x.id)).map(x=>x.id),[id(1),id(2)]);
assert.equal(catalog.versions(rows[0]).length,2);
assert(!catalog.list({scope:'letters'},today).some(r=>r.kind==='工作计划'));
assert.equal(catalog.list({scope:'all',project:'虚构甲'},today).filter(x=>x.id===id(3)).length,1);
let records=[],g='',calls=[],delayResolve;
const send=async req=>{
 calls.push(req.op);
 if(req.op==='replace'){records=req.rows;g=req.generation;if(delayResolve)await new Promise(res=>{delayResolve=res});return {version:1,generation:g}}
 if(req.op==='clear'){records=[];g='';return {version:1}}
 if(req.generation!==g)throw Error('stale');return{version:1,generation:g,ids:F.fallback(records,req.query,s=>s,req.mode)};
};
let serial=0,nonce=()=> '01234567-89ab-cdef-0123-'+(++serial).toString(16).padStart(12,'0');
(async()=>{
 const engine=F.create({send,normalize:norm,nonce});
 assert.equal((await engine.run(rows,'公')).source, 'sqlite');assert.deepEqual((await engine.run(rows,'026',()=>true,'number')).ids,[id(1),id(2),id(4)]);
 assert.deepEqual(calls,['replace','search','search']);
 await engine.run(rows.filter(r=>r.id!==id(1)),'公变');
 assert.deepEqual(calls,['replace','search','search','replace','search']);
 delayResolve=true;
 const changed=rows.slice(1).map(r=>({...r,title:r.title+'改'}));
 const old=engine.run(changed,'公');await new Promise(r=>setTimeout(r,0));
 const cleared=engine.clear();const next=engine.run(rows,'公');
 const unlock=delayResolve;delayResolve=null;unlock();assert.equal(await old,null);await cleared;assert.equal((await next).source,'sqlite');
 assert.deepEqual(calls.slice(-4),['replace','clear','replace','search']);
 await engine.clear();assert.equal(records.length,0);assert.equal(rows.length,5);
 const aliases=[row(21,'虚构函','紫樾府〔2026〕017号','虚构甲'),row(22,'虚构函','紫境雅苑〔2026〕017号','虚构甲')];
 for(const bridge of [send,null]){
  const probe=F.create({send:bridge,normalize:norm,numberKey:R.numberKey,nonce});
  for(const item of aliases){
   const result=await probe.run(aliases,item.number,()=>true,'number');
   assert.deepEqual(result.ids,[item.id]);
   assert.equal(result.source,bridge?'sqlite':'js');
  }
  await probe.clear();
 }
 const noBridge=F.create({send:null,normalize:norm});assert.equal((await noBridge.run(rows,'公')).source,'js');
 const bad=F.create({send:async q=>q.op==='replace'?{version:1,generation:q.generation}:{version:1,generation:q.generation,ids:[id(9)]},normalize:norm,nonce});
 assert.equal((await bad.run(rows,'公')).source,'js');
 console.log('PASS SQLite metadata projection, Han, exact number/date, privacy, original catalog, generation reuse, race and fallback');
})().catch(e=>{console.error(e);process.exitCode=1});
