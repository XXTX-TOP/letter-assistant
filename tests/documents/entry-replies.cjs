'use strict';
// Hold one read while the user types or chooses a different source.
// A failed or late request must leave both the editor and original ledger alone.
const {assert,fs,path,out,raw,start,main}=require('./editor-fixture.cjs');
main(async browser=>{
 const {context,p}=await start(browser,1,'',{identity:'restore-reply'});
 try{
  const result=await p.evaluate(async raw=>{
   const input=validDraft(JSON.parse(raw)),events=[];
   const file=new File(['fixture'],'空载荷.txt');
   const row=filing.prepare(input,{},file.name,'合成测试');
   filing.capture(file,file.name,'',row);await filing.flush();
   const initial=await filing.summary();
   if(initial.length!==1)throw Error('expected one synthetic record');
   filing.reset();letterDoc.bind();
   const type=value=>{$('docBody').value=value;projectUI.changeStyle('docBody')};
   type('原通知');
   if(!projectUI.flush())throw Error('test notice save');
   const port=webkit.messageHandlers.documentSession,send=port.postMessage;
   port.postMessage=async m=>{
    if(m.op==='template'||m.op==='edited')events.push(m.op);
    return send(m);
   };
   const resume=filing.resume;
   filing.resume=r=>{events.push('resume-family');return resume(r)};
   window.confirm=()=>{events.push('confirm');return true};
   await dispatchHub.open('letters');
   const before=()=>({kind:projectUI.kind,version:letterDoc.generation,
    value:projectUI.active?$('docBody').value:getDraft().body===input.body?'old letter':'other'});
   const pause=()=>{
    let started,done;
    const signal=new Promise(ok=>started=ok),gate=new Promise(ok=>done=ok);
    return {read:x=>{started();return gate.then(()=>x)},signal,done};
   };
   const delayed=pause(),draft=filing.draft;
   filing.draft=async r=>delayed.read(await draft(r));
   const opening=$('archiveEdit').onclick();
   await delayed.signal;
   type('等待归档时的新输入');
   const expected=before();events.length=0;
   delayed.done();await opening;filing.draft=draft;
   const archive={expected,actual:before(),events:events.slice(),active:dispatchHub.active};
   dispatchHub.close();
   const preset=templatePreset.create({...input,body:'选中的新模板'},'合成个人模板',{wording:true});
   const text=JSON.stringify(preset),old=pause(),latest=pause();
   const previous=$('load').onchange({target:{files:[{name:'合成.草稿.json',size:raw.length,text:()=>old.read(raw)}]}});
   await old.signal;
   const openingPreset=wordSession.presets.load({size:text.length,text:()=>latest.read(text)});
   await latest.signal;
   const expectedFile=before();events.length=0;
   old.done();await previous;await photoDrafts.flush();
   const earlier={expected:expectedFile,actual:before(),events:events.slice()};
   latest.done();await openingPreset;await photoDrafts.flush();
   const last={onlyLatest:!projectUI.active&&getDraft().body===templatePreset.start(preset).body,
    events:events.slice(),generation:letterDoc.generation};
   return {archive,earlier,last,sameRecord:JSON.stringify(initial)===JSON.stringify(await filing.summary())};
  },raw);
  console.log(JSON.stringify(result));
  fs.writeFileSync(path.join(out,'entry-replies.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  for(const r of [result.archive,result.earlier]){
   assert.deepEqual(r.actual,r.expected);
   assert.deepEqual(r.events,[]);
  }
  assert(result.archive.active&&result.sameRecord);
  assert(result.last.onlyLatest);
  assert.deepEqual(result.last.events,['confirm','edited']);
  assert.equal(result.last.generation,result.earlier.expected.version+1);
  console.log('PASS newer edits and pending template choice invalidate previous source');
 }finally{await context.close()}
}).catch(e=>{console.error(e.message.slice(0,230),e.stack?.split('\n').filter(s=>s.includes(' at ')).slice(0,3));process.exitCode=1});
