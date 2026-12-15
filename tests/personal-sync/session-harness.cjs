'use strict';
// Inject an isolated, strictly leased simulation of the personalVault channel.
// No shared app entrypoint, Apple account, panel, bookmarks or network.
const {sha,memory,Objects,filing,templates,photoSource,draft}=require('./fixtures.cjs');
const assert=require('node:assert/strict');
const A=sha('合成资料库 A'),B=sha('合成资料库 B'),C=sha('合成资料库 C');
const from64=url=>new Uint8Array(Buffer.from(url.split(',').pop(),'base64'));
const {open}=require('../../src/personal-session.js');
const factory=require('./store-adapter.cjs');
const defer=()=>Promise.withResolvers();
const later=()=>new Promise(resolve=>setImmediate(resolve));
const matches=(m,g)=>!!g&&m.lease===g.lease&&m.scope===g.scope;
function harness(){
 const events=new EventTarget(),tasks=new Map(),seen=[],sent=[],store=memory(),grants=[],controls=[];
 const servers=new Map([A,B,C].map(scope=>[scope,new Objects(scope)]));
 const transfers=new Map();
 let granted=null,counter=0,remembered=false;
 const state=()=>({connected:!!granted,savedFolder:remembered});
 async function route(m){
  assert.equal(m.space,'personal/v1');
  if(m.op==='status')return state();
  if(m.op==='connect'){
   if(granted)return {error:'unavailable'};
   const scope=m.scope||A;
   granted={space:m.space,authorized:true,scope,lease:'lease-'+(++counter).toString().padStart(16,'0')};
   grants.push({...granted});remembered=true;
   return {...granted};
  }
  if(m.op==='disconnect'||m.op==='forget'){
   if(granted?!matches(m,granted):m.lease||m.scope)return {error:'disconnected'};
   granted=null;transfers.clear();if(m.op==='forget')remembered=false;
   return state();
  }
  if(!matches(m,granted))return {error:'disconnected'};
  const server=servers.get(m.scope);
  if(m.op==='list')return server.list();
  if(m.op==='open'||m.op==='write'){
   const id='transfer-'+(++counter);
   const blob=m.op==='open'?await server.read(m.token,m.index):null;
   const token=m.index&&m.op==='write'?sha('opaque:'+m.token):m.token;
   const size=blob?blob.size:m.size;
   const ticket={id,name:token+(m.index?'.lar':'.lad'),size,chunk:384*1024};
   transfers.set(id,{...m,parts:[],blob,ticket});return ticket;
  }
  const tx=transfers.get(m.id);
  if(m.op==='cancel'){transfers.delete(m.id);return true}
  assert.ok(tx&&matches(m,tx),'跨连接使用传输编号');
  if(m.op==='pull'){
   const offset=m.part*tx.ticket.chunk;
   const bytes=await tx.blob.slice(offset,offset+tx.ticket.chunk).arrayBuffer();
   if(m.last)transfers.delete(m.id);
   return Buffer.from(bytes).toString('base64');
  }
  if(m.op==='push'){
   assert.equal(m.part,tx.parts.length);
   tx.parts.push(Buffer.from(m.data,'base64'));
   return tx.parts.reduce((n,b)=>n+b.length,0);
  }
  assert.equal(m.op,'commit');transfers.delete(m.id);
  await server.put(tx.token,new Blob(tx.parts),tx.index);
  return true;
 }
 function intercept(match,reply){
  const index=controls.push({match,reply});return index;
 }
 function hold(match,{after=true}={}){
  const entered=defer(),proceed=defer();
  intercept(match,async(m,send)=>{
   const reply=after?await send():null;
   entered.resolve(m);await proceed.promise;
   return after?reply:send();
  });
  return {entered:entered.promise,finish:proceed.resolve};
 }
 const post=async message=>{
  const m=structuredClone(message);sent.push(m);
  const at=controls.findIndex(rule=>rule.match(m));
  if(at<0)return route(m);
  return controls.splice(at,1)[0].reply(m,()=>route(m));
 };
 events.webkit={messageHandlers:{personalVault:{postMessage:post}}};
 const options={host:events,factory,store,filing,templates,photoSource,from64,notify:n=>seen.push(n),
  scheduler:{schedule(fn,ms){tasks.set(fn,ms);return fn},unschedule(fn){tasks.delete(fn)}}};
 const make=overrides=>open({...options,...overrides});
 function invalidate(){
  granted=null;remembered=false;transfers.clear();
 }
 function account(){
  invalidate();
  events.dispatchEvent(new Event('personalVaultAccountChanged'));
 }
 function lease(){return granted?.lease}
 async function save(handle,body='合成稿件'){
  const value=draft();value.body=body;
  const include=(await handle.attachments(value)).map(a=>a.id);
  return handle.save({type:'draft',title:'合成稿件',value,include});
 }
 const model={factory,store,filing,templates,photoSource,from64,scheduler:options.scheduler};
 return {make,model,events,tasks,seen,sent,store,grants,servers,transfers,post,hold,intercept,invalidate,account,lease,save};
}
module.exports={harness,defer,later,A,B,C};
