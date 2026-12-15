'use strict';
// Reject a stale ledger selection, a failed current write and an unverified
// attachment before any restore or family handoff. Only a disposable database.
const {assert,fs,path,out,raw,start,main}=require('./editor-fixture.cjs');

main(async browser=>{
 const {context,p}=await start(browser,1,'',{identity:'archive-refusal'});
 try{
  const rows=await p.evaluate(async raw=>{
   const input=validDraft(JSON.parse(raw)),records=[],events=[];
   const file=new File(['no external output'],'合成占位.txt');
   const row=filing.prepare(input,{},file.name,'合成测试');
   filing.capture(file,file.name,'',row);await filing.flush();
   const list=await filing.summary();
   if(list.length!==1||list[0].photos.length!==4)throw Error('test archive setup');
   const id=list[0].id,history=JSON.stringify(await filing.history(id));
   filing.reset();letterDoc.bind();
   $('docBody').value='保留原通知';projectUI.changeStyle('docBody');
   if(!projectUI.flush())throw Error('test notice');
   const before=()=>JSON.stringify(projectUI.get()),guard={locked:false,allow:false};
   const port=webkit.messageHandlers.documentSession,send=port.postMessage;
   port.postMessage=async m=>{
    if(m.op==='template'||m.op==='edited')events.push(m.op);
    return send(m);
   };
   window.letterPeers={...window.letterPeers,summary:()=>'',changed(){},guard(){events.push('guard');return guard.locked}};
   window.confirm=()=>{events.push('confirm');return guard.allow};
   const replace=photoDrafts.willReplace,link=filing.resume;
   photoDrafts.willReplace=k=>{events.push('willReplace');return replace(k)};
   filing.resume=r=>{events.push('resume-family');return link(r)};
   await dispatchHub.open('letters');
   const attempt=async entry=>{
    const value=before(),gen=letterDoc.generation;
    events.length=0;
    await $('archiveEdit').onclick();
    records.push({entry,events:events.slice(),active:dispatchHub.active,
     unchanged:projectUI.active&&before()===value&&letterDoc.generation===gen,
     sameRecord:JSON.stringify(await filing.summary())===JSON.stringify(list)&&
     JSON.stringify(await filing.history(id))===history,
     rejected:!!document.querySelector('.archiveNote.error')});
   };
   await attempt('cancel');
   guard.allow=true;guard.locked=true;
   await attempt('locked');
   guard.locked=false;
   const draft=filing.draft;
   filing.draft=async r=>{
    const content=await draft(r);
    dispatchHub.close();await dispatchHub.open('letters');
    return content;
   };
   try{await attempt('reopened')}finally{filing.draft=draft}
   $('docBody').value='保住尚未暂存的通知文字';projectUI.changeStyle('docBody');
   let writes=0;
   const set=Storage.prototype.setItem;
   Storage.prototype.setItem=function(...args){
    if(this===sessionStorage){writes++;throw Error('synthetic current save failure')}
    return set.apply(this,args);
   };
   try{await attempt('failed-write')}finally{Storage.prototype.setItem=set}
   Object.assign(records.at(-1),{writes,dirty:projectUI.unwritten});
   if(!projectUI.flush())throw Error('retry current notice');
   await filing.transaction(['payload'],s=>{
    s('payload').put(new Blob(['invalid synthetic bytes']),list[0].photos[1]);
   },'readwrite');
   await attempt('damaged-picture');
   return records;
  },raw);
  fs.writeFileSync(path.join(out,'archive-refusal.json'),JSON.stringify(rows,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(rows));
  for(const r of rows){
   assert(r.unchanged&&r.sameRecord&&r.active,r.entry);
   assert.deepEqual(r.events,r.entry==='cancel'?['guard','confirm']:
    ['locked','failed-write'].includes(r.entry)?['guard']:[],r.entry);
   if(r.entry==='failed-write')assert(r.dirty&&r.writes>0);
   if(r.entry==='damaged-picture')assert(r.rejected);
  }
  console.log('PASS archive stayed unchanged under cancellation, lock, reopen, failed write and damaged photo');
 }finally{await context.close()}
}).catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1});
