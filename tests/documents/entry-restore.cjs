'use strict';
// Route only actual editable content. Never activate the Word host, a real
// archive, the OS clipboard or file pickers. The payload is an explicit stub.
const {assert,fs,path,out,raw,start,main}=require('./editor-fixture.cjs');

async function open(browser,entry){
 const {p,context}=await start(browser,1,'',{identity:'restore-'+entry});
 try{
  return await p.evaluate(async({raw,entry})=>{
   letterDoc.bind();
   $('docBody').value='窗口内的合成通知';
   projectUI.changeStyle('docBody');
   if(!projectUI.flush())throw Error('test notice save');
   const original=JSON.parse(raw),expected=validDraft(original);
   const events=[],calls=[];
   const port=webkit.messageHandlers.documentSession,post=port.postMessage;
   port.postMessage=async m=>{
    if(m.op==='edited'||m.op==='template')events.push(m.op+'/'+(m.generation??m.name));
    return post(m);
   };
   const replace=photoDrafts.willReplace;
   photoDrafts.willReplace=k=>{events.push('willReplace/'+k);return replace(k)};
   window.confirm=()=>{calls.push('confirm');return true};
   const version=letterDoc.generation;
   let sameRecord=null,sameFamily=null,draftImages=null,marked=null;
   if(entry==='archive'){
    const file=new File(['synthetic receipt, not a Word file'],'合成占位.txt');
    const row=filing.prepare(expected,{},file.name,'合成测试');
    filing.capture(file,file.name,'',row);await filing.flush();
    const saved=(await filing.summary())[0];
    if(!saved||saved.photos.length!==4||saved.events)throw Error('test fixture archive');
    const before=JSON.stringify(saved),history=JSON.stringify(await filing.history(saved.id));
    const resume=filing.resume;
    filing.resume=r=>{events.push('resume-family');return resume(r)};
    filing.reset();await dispatchHub.open('letters');
    await $('archiveEdit').onclick();
    const now=await filing.summary();
    sameRecord=now.length===1&&JSON.stringify(now[0])===before&&
     JSON.stringify(await filing.history(saved.id))===history;
    const current=getDraft();
    draftImages=current.blocks.length===4&&current.blocks.every((b,i)=>b.caption===expected.blocks[i].caption&&
     b.pics.length===1&&b.pics[0].url===expected.blocks[i].pics[0].url);
    sameFamily=!projectUI.active&&filing.prepare(current,{},file.name,'合成测试').family===row.family;
    marked=!dispatchHub.active&&current.subject===expected.subject&&current.body===expected.body;
   }else if(entry==='preset'){
    const file=templatePreset.create(original,'四图稿文字模板',{organization:true,wording:true});
    const target=templatePreset.start(file);
    if(!target.body)throw Error('test preset wording');
    wordSession.presets.open(file);
    marked=!projectUI.active&&getDraft().body===target.body&&getDraft().subject===target.subject;
   }else{
    $('startIssue').click();
    const fields={project:'示例项目',topic:'单点复核',recipient:'示例单位',facts:'请复核一处',request:'确认处理时间',company:'合成单位',seq:'5'};
    for(const [k,v] of Object.entries(fields)){
     const n=document.querySelector('[data-issue="'+k+'"]');n.value=v;n.oninput();
    }
    const b=document.querySelector('.issueSubmit button');
    if(b.disabled)throw Error('test issue input');
    await b.onclick();
    marked=!projectUI.active&&!$('issueWindow').open&&getDraft().subject==='关于示例项目单点复核的函'&&
     getDraft().body.includes(fields.facts)&&getDraft().body.includes(fields.request);
   }
   await photoDrafts.flush();
   return {entry,version,after:letterDoc.generation,kind:projectUI.kind,events,calls,
    marked,sameRecord,sameFamily,draftImages};
  },{raw,entry});
 }finally{await context.close()}
}
main(async browser=>{
 const rows=[];
 for(const kind of ['archive','preset','issue']){
  const row=await open(browser,kind);
  console.log(JSON.stringify(row));rows.push(row);
 }
 fs.writeFileSync(path.join(out,'routes-extra.json'),JSON.stringify(rows,null,2)+'\n',{flag:'wx'});
 for(const row of rows){
  const expected=['willReplace/工作联系函','edited/2'];
  if(row.entry==='archive'){
   expected.push('resume-family');
   assert(row.sameRecord&&row.sameFamily&&row.draftImages);
  }
  assert.equal(row.kind,'工作联系函',row.entry);
  assert(row.marked);
  assert.deepEqual(row.events,expected);
  assert.equal(row.after,row.version+1);
 }
 console.log('PASS archived editable copy, typed local template and prepared letter');
}).catch(e=>{console.error(e.message.slice(0,230),e.stack?.split('\n').filter(s=>s.includes(' at ')).slice(0,3));process.exitCode=1});
