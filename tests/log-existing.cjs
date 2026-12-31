// Synthetic in-process operations only: no network, files or desktop windows.
'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const secret='CANARY-NEVER-RECORD',nodes=new Map(),created=[];
const fail=()=>{throw Error(secret)},noop=()=>{};
function el(){
 const node={value:'',addEventListener:noop,before:noop,after:noop,append:noop,focus:noop,setAttribute:noop,
  classList:{contains:()=>false,add:noop,remove:noop,toggle:noop}};
 created.push(node);return node;
}
const $=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
let clock=5;
const ctx=vm.createContext({setTimeout:()=>1,clearTimeout:noop,navigator:{platform:'MacIntel'},
 performance:{now:()=>++clock},document:{createElement:el,body:el(),addEventListener:noop},
 window:{addEventListener:noop},DOMException,Blob,notify:noop,$,wordSession:{saved:noop},
 nativeSong:null,wordOutput:{model:m=>m,record:noop}});
const read=id=>vm.runInContext(fs.readFileSync('src/'+id+'.js','utf8'),ctx,{filename:id+'.js'});
for(const script of ['diagnostics','save-client','export-client'])read(script);
const journal=ctx.letterLog;
const last=()=>journal.report().events.at(-1);
function pair(name,status,stage){
 const report=journal.report(),e=report.events.at(-1);
 assert.equal(e.code,status);
 assert(e.trace>0);
 const rows=Array.from(report.events).filter(v=>v.trace===e.trace);
 assert.deepEqual(rows.map(v=>v.code),[name+'_BEGIN',status]);
 assert.equal(report.axes.source[e.values.source],stage);
 assert(!JSON.stringify(report).includes(secret));
}
async function output(){
 const docx=vm.runInContext('docx',ctx);
 const m={subject:secret},blob=new Blob([secret]);
 ctx.writeLetter=async()=>blob;
 assert.equal(await docx(m),blob);pair('WORD','WORD','核对');
 ctx.writeLetter=fail;
 await assert.rejects(docx(m));pair('WORD','WORD_FAIL','生成副本');
 let done;
 ctx.writeLetter=()=>new Promise(r=>{done=r});
 const pending=docx(m);
 $('cancelWordBuild').onclick();
 await assert.rejects(pending,{name:'AbortError'});
 done(blob);await new Promise(r=>setImmediate(r));
 pair('WORD','WORD_CANCEL','生成副本');
 let mode='';
 const wire={postMessage:async q=>{
  if(q.op==='begin'){
   clock+=1000;
   return mode==='cancel'?{cancelled:true}:{id:secret,chunk:1024};
  }
  if(q.op==='part')return blob.size;
  if(q.op==='commit'){if(mode==='fail')fail();return {name:secret,sha:secret}}
 }};
 ctx.FileReader=class{readAsDataURL(){this.result='data:,'+secret;this.onload()}};
 assert(await ctx.saveInChunks(wire,blob,secret,''));
 pair('FILE','FILE','核对');assert(last().ms<1000);
 mode='fail';assert.equal(await ctx.saveInChunks(wire,blob,secret,''),false);
 pair('FILE','FILE_FAIL','提交更改');
 mode='cancel';assert.equal(await ctx.saveInChunks(wire,blob,secret,''),false);
 pair('FILE','FILE_CANCEL','文件选择');
 assert(!journal.stats().some(r=>r.name==='FILE_CANCEL'));
}
async function peers(){
 let allowed=false,sends=0;
 Object.assign(ctx,{peerPresentation:{editStream:()=>({reset:noop}),check:v=>v,heading:()=>secret,status:noop},
  projectUI:{active:false},projectDocs:{},filing:{},pdfPosition:null,ready:()=>true,confirm:()=>allowed,
  roomPhotos:()=>({notice:noop,close:noop,status:noop}),getDraft:()=>({title:secret}),requestAnimationFrame:()=>1});
 const handler={postMessage:()=>{sends++;return Promise.resolve()}};
 ctx.window.webkit={messageHandlers:{letterPeer:handler}};
 read('peer');
 created.find(n=>n.id==='peerName').value=secret;
 const button=name=>created.find(n=>n.textContent===name).onclick();
 await button('共享当前文稿');assert.equal(sends,0);
 pair('PEER_HOST','PEER_HOST_CANCEL','核对');
 await button('查找同网邀请');assert.equal(sends,1);
 const receive=ctx.window.letterPeers.receive;
 receive(JSON.stringify({event:'status',mode:'browse',conflicts:[],pending:[],room:secret,rev:0}));
 pair('PEER_FIND','PEER_FIND_OK','等待原生响应');
 receive('');
 handler.postMessage=fail;
 await button('查找同网邀请');
 pair('PEER_FIND','PEER_FIND_FAIL','等待原生响应');
}
(async()=>{
 journal.configure(1);
 for(const [start,stop] of [['SAVE','SAVE'],['FONT','FALLBACK'],['PDF','PDF_FAIL']]){
  const end=journal.measure(start,'verify');
  end(stop,{name:secret,stack:secret});end(stop);
  pair(start,stop,'核对');
 }
 await output();await peers();
 const old=journal.measure('SAVE');
 await journal.clear();old('WRITE');
 assert(!journal.events().length);
 journal.configure(0);
 const save=journal.measure('SAVE','write');
 save('SAVE');save('WRITE');
 assert.equal(last().code,'SAVE');assert(!last().trace);
 const history=await journal.history();
 assert(!JSON.stringify(history).includes(secret));
 assert.equal(history.days[0].counts.filter(c=>c.code==='SAVE').reduce((n,c)=>n+c.n,0),1);
 console.log('PASS export success, fail, cancel, no late publication, file wait excluded, collaboration launch/stop and single counting');
})().catch(e=>{console.error(e);process.exitCode=1});
