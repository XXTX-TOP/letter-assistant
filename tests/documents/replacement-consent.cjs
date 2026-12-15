'use strict';
// Replacing a saved notice reuses its native file. An empty, unbound editor
// must stay frictionless. Nothing in this test opens a picker or a real file.
const {assert,fs,path,out,raw,start,main}=require('./editor-fixture.cjs');

async function probe(browser,state){
 const {context,p}=await start(browser,1,'',{identity:'consent-'+state});
 try{
  return await p.evaluate(async({raw,state})=>{
   if(state!=='untouched')letterDoc.bind();
   if(state==='edited'){
    $('docBody').value='必须保留的通知正文';
    projectUI.changeStyle('docBody');
    if(!projectUI.flush())throw Error('test notice not saved');
   }
   const snapshot=()=>JSON.stringify(projectUI.active?projectUI.get():getDraft());
   const before=snapshot(),version=letterDoc.generation;
   const events=[],prompts=[];
   const willReplace=photoDrafts.willReplace;
   photoDrafts.willReplace=k=>{events.push('willReplace/'+k);return willReplace(k)};
   const port=webkit.messageHandlers.documentSession,send=port.postMessage;
   port.postMessage=async m=>{
    if(m.op==='edited'||m.op==='template')events.push(m.op+'/'+(m.generation??m.name));
    return send(m);
   };
   window.confirm=message=>{prompts.push(message);return false};
   await $('load').onchange({target:{files:[{name:'合成.草稿.json',size:raw.length,text:async()=>raw}]}});
   await photoDrafts.flush();
   return {state,prompts,events,unchanged:snapshot()===before,version,
    after:letterDoc.generation,kind:projectUI.kind};
  },{raw,state});
 }finally{await context.close()}
}
main(async browser=>{
 const records=[];
 for(const state of ['edited','bound','untouched'])records.push(await probe(browser,state));
 fs.writeFileSync(path.join(out,'consent.json'),JSON.stringify(records,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(records));
 for(const r of records){
  const cancel=r.state!=='untouched';
  assert.equal(r.unchanged,cancel,r.state);
  assert.equal(r.after,r.version+(cancel?0:1));
  assert.equal(r.kind,cancel?'对外通知':'工作联系函');
  assert.deepEqual(r.events,cancel?[]:['willReplace/工作联系函','edited/1']);
  assert.equal(r.prompts.length,cancel?1:0);
 }
 console.log('PASS cross-kind refusal and fresh unbound file import');
}).catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1});
