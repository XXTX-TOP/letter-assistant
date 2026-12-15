'use strict';
// A native bridge double records only operation names and edit numbers.
// Dispatch a real shelf click, loading a checked four-picture local record.
const {assert,fs,path,tests,execFileSync,out,raw,start,main}=require('./editor-fixture.cjs');
const routes=['same','from-notice','cancel','new-template','locked'];
const source=JSON.parse(raw);
source.blocks[0].pics[0]=JSON.parse(execFileSync('python3',['-B','-c',
 'from synthetic_letter import image;import json;print(json.dumps(image(6,large=True)[1]))'
],{cwd:tests,encoding:'utf8'}));
const sourceText=JSON.stringify(source);

async function run(browser,route){
 const letter=['same','cancel'].includes(route);
 const {context,p}=await start(browser,1,letter?raw:'',{identity:'route-'+route});
 try{
  await p.evaluate(async({route,raw})=>{
   const chosen=JSON.parse(raw);
   chosen.subject='恢复合成件';
   chosen.blocks[0].caption='专用图片二';
   chosen.body+='\n只恢复此份原稿。';
   if(!photoDrafts.large(chosen))throw Error('routed fixture must use large storage');
   window.selectedLetter=chosen;
   letterDoc.bind();
   if(projectUI.active){
    $('docBody').value='通知原稿，未确认前不能替换。';
    projectUI.changeStyle('docBody');
    if(!projectUI.flush())throw Error('notice baseline not saved');
   }
   while(letterDoc.generation<3)letterDoc.changed();
   if(route!=='new-template'){
    await photoDrafts.save(chosen,'选中的合成函',true);
    await photoDrafts.flush();
    $('shelfButton').click();
   }
   const port=webkit.messageHandlers.documentSession,send=port.postMessage;
   const before=()=>JSON.stringify(projectUI.active?projectUI.get():getDraft());
   const events=[],calls=[];
   const original=before(),kind=projectUI.kind,generation=letterDoc.generation;
   window.confirm=()=>{calls.push('confirm');return route!=='cancel'};
   const peers=window.letterPeers||{};
   window.letterPeers={summary:()=>'',changed(){},...peers,guard(){calls.push('guard');return route==='locked'}};
   port.postMessage=async msg=>{
    if(msg.op==='edited')events.push('edited/'+msg.generation);
    if(msg.op==='template')events.push('template/'+msg.name);
    return send(msg);
   };
   for(const name of ['willReplace','resume']){
    const fn=photoDrafts[name];
    photoDrafts[name]=function(...args){
     events.push(name+'/'+args[0]);
     return fn.apply(this,args);
    };
   }
   window.routeResult=async()=>{
    const d=projectUI.active?projectUI.get():getDraft(),want=window.selectedLetter;
    const matched=!projectUI.active&&d.subject===want.subject&&d.body===want.body&&
     d.blocks.length===4&&d.blocks.every((b,i)=>b.caption===want.blocks[i].caption&&
     b.pics.length===1&&b.pics[0].url===want.blocks[i].pics[0].url);
    let durable=false;
    if(matched){
     const k='工作联系函',ref=photoDrafts.active(k);
     const version=await photoDrafts.read(photoDrafts.working(k),ref);
     durable=!!ref&&version.subject===want.subject&&version.body===want.body&&
      version.blocks.length===4&&version.blocks.every((b,i)=>b.caption===want.blocks[i].caption&&
       b.pics[0].url===want.blocks[i].pics[0].url);
    }
    return {route,events,calls,from:kind,to:projectUI.kind,generation,durable,
     after:letterDoc.generation,matched,unchanged:original===before(),panelClosed:$('draftShelf').hidden};
   };
  },{route,raw:sourceText});
  if(route==='new-template'){
   await p.evaluate(()=>projectUI.choose('工作联系函'));
  }else{
   await p.waitForFunction(()=>[...$('shelfList').querySelectorAll('li b')].some(b=>b.textContent==='选中的合成函'));
   await p.evaluate(async()=>{
    const row=[...$('shelfList').querySelectorAll('li')].find(r=>r.querySelector('b').textContent==='选中的合成函');
    await row.querySelector('button').onclick();
    await photoDrafts.flush();
   });
  }
  return await p.evaluate(()=>window.routeResult());
 }finally{await context.close()}
}
main(async browser=>{
 const proof={host:'offline Chromium with simulated native windows; local synthetic images',results:[]};
 for(const name of routes){
  const result=await run(browser,name);
  proof.results.push(result);
  console.log(JSON.stringify(result));
 }
 fs.writeFileSync(path.join(out,'routes.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
 for(const r of proof.results){
  const restores=['same','from-notice'].includes(r.route);
  assert.deepEqual(r.events,restores?['willReplace/工作联系函','edited/4']:
   r.route==='new-template'?['template/工作联系函']:[],r.route);
  assert.equal(r.generation,3);
  assert.equal(r.after,restores?4:3);
  assert.equal(r.matched,restores);
  assert.equal(r.durable,restores);
  assert.equal(r.unchanged,!restores);
  assert.equal(r.panelClosed,restores||r.route==='new-template');
  // A lock takes priority over consent. A bound notification is a real
  // document, even though the inactive letter form happens to be blank.
  assert.deepEqual(r.calls,restores||r.route==='cancel'?['guard','confirm']:['guard'],r.route);
 }
 console.log('PASS actual recovery, template command, cancellation and peer guard');
}).catch(e=>{console.error(e.message.slice(0,340),e.stack?.split('\n').filter(s=>s.includes(' at ')).slice(0,2));process.exitCode=1});
