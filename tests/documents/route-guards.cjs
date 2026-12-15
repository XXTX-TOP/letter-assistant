'use strict';
// One synthetic notification, one checked four-image letter, and deferred reads.
// This exercises the actual shelf and file input handlers without a window.
const {assert,fs,path,out,raw,start,main}=require('./editor-fixture.cjs');

main(async browser=>{
 const {p,context}=await start(browser,1,'',{identity:'route-guard'});
 const result={host:'offline Chromium, simulated native messages, no AppKit'};
 try{
  await p.evaluate(async raw=>{
   letterDoc.bind();
   const incoming=JSON.parse(raw);
   await photoDrafts.save(incoming,'选中的合成件',true);
   await photoDrafts.flush();
   const port=webkit.messageHandlers.documentSession,send=port.postMessage,events=[];
   port.postMessage=async msg=>{
    if(msg.op==='edited'||msg.op==='template')events.push(msg.op);
    return send(msg);
   };
   const replace=photoDrafts.willReplace;
   photoDrafts.willReplace=k=>{events.push('willReplace');return replace(k)};
   const type=text=>{
    $('docBody').value=text;
    projectUI.changeStyle('docBody');
   };
   const snapshot=()=>({kind:projectUI.kind,body:$('docBody').value,
    version:letterDoc.generation,dirty:projectUI.unwritten});
   const recover=()=>[...$('shelfList').querySelectorAll('li')].find(
    li=>li.querySelector('b').textContent==='选中的合成件').querySelector('button').onclick();
   const delay=async action=>{
    const read=photoDrafts.read;
    let go,start;
    const paused=new Promise(r=>start=r),done=new Promise(r=>go=r);
    photoDrafts.read=async(...args)=>{
     const d=await read(...args);
     start();await done;return d;
    };
    try{
     events.length=0;
     const loading=recover();
     await paused;
     action();const expected=snapshot();
     go();await loading;await photoDrafts.flush();
     return {expected,actual:snapshot(),events:events.slice(),visible:!$('draftShelf').hidden};
    }finally{go();photoDrafts.read=read}
   };
   window.confirm=()=>true;
   window.routeGuard={snapshot,events,type,recover,delay};
   type('尚未写入的本机通知');
   $('shelfButton').click();
  },raw);
  const visible=()=>p.waitForFunction(()=>[...$('shelfList').querySelectorAll('b')].some(
   b=>b.textContent==='选中的合成件'));
  await visible();
  result.refusal=await p.evaluate(async()=>{
   const g=routeGuard,before=g.snapshot(),set=Storage.prototype.setItem;
   let writes=0;
   Storage.prototype.setItem=function(...args){
    if(this===sessionStorage){writes++;throw Error('synthetic storage failure')}
    return set.apply(this,args);
   };
   g.events.length=0;
   try{await g.recover()}finally{Storage.prototype.setItem=set}
   const proof={before,after:g.snapshot(),writes,events:g.events.slice(),visible:!$('draftShelf').hidden};
   if(!projectUI.flush())throw Error('notice retry failed');
   return proof;
  });
  const r=result.refusal;
  assert(r.writes&&r.visible&&r.after.dirty);
  assert.deepEqual(r.before,r.after);
  assert.deepEqual(r.events,[]);
  result.reopened=await p.evaluate(()=>routeGuard.delay(()=>{
   $('shelfClose').click();$('shelfButton').click();
  }));
  assert(result.reopened.visible);
  assert.deepEqual(result.reopened.events,[]);
  assert.deepEqual(result.reopened.expected,result.reopened.actual);
  await visible();
  result.intervening=await p.evaluate(()=>routeGuard.delay(()=>routeGuard.type('等待读取时又写了一句')));
  assert(result.intervening.visible);
  assert.deepEqual(result.intervening.events,['edited']);
  assert.deepEqual(result.intervening.expected,result.intervening.actual);
  result.file=await p.evaluate(async raw=>{
   $('shelfClose').click();
   routeGuard.events.length=0;
   let go;const text=new Promise(r=>go=r);
   const open=$('load').onchange({target:{files:[{name:'合成.草稿.json',size:raw.length,text:()=>text}]}});
   routeGuard.type('文件迟到前的新输入');
   const expected=routeGuard.snapshot();
   go(raw);await open;
   return {expected,actual:routeGuard.snapshot(),events:routeGuard.events.slice()};
  },raw);
  assert.deepEqual(result.file.events,['edited']);
  assert.deepEqual(result.file.expected,result.file.actual);
  fs.writeFileSync(path.join(out,'route-guards.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log('PASS failed notice flush retains input without handoff, clean retry');
  console.log('PASS superseded shelf load, later edit and delayed local file ignored');
 }finally{await context.close()}
}).catch(e=>{console.error(e.message.slice(0,300),e.stack?.split('\n').filter(s=>s.includes(' at ')).slice(0,3));process.exitCode=1});
