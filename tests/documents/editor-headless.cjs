'use strict';
// One synthetic long letter and an empty notice.
const {assert,fs,path,tests,execFileSync,out,raw,errors,start,main}=require('./editor-fixture.cjs');

// Time only a view change and the next animation callback. This is a
// measurement inside the shell, not a WebKit/physical display frame rate.
async function geometry(p){
 return p.evaluate(async()=>{
  const body=$('body'),editor=document.querySelector('.editor'),desk=$('desk');
  const check=(ok,reason)=>{if(!ok)throw Error(reason)};
  const frame=()=>new Promise(r=>requestAnimationFrame(r));
  const position=()=>[body.selectionStart,body.selectionEnd,body.selectionDirection];
  const toggle=async on=>{
   const t=performance.now();check(await letterFocus.toggle(),'toggle refused');
   const box=body.getBoundingClientRect(),ack=performance.now();
   check(on===letterFocus.expanded&&body===$('body')&&body===document.activeElement,'field identity');
   if(on){
    check(box.width>=innerWidth-2&&box.height>=innerHeight-2,'expanded dimensions');
    check(getComputedStyle(document.querySelector('.view')).visibility==='hidden','preview not hidden');
   }
   await frame();
   return {layoutMs:ack-t,frameMs:performance.now()-t};
  };
  body.scrollIntoView({block:'center'});await frame();
  const entry=body.parentElement.querySelector('.la-expand');
  const buttons=[...entry.parentElement.querySelectorAll('button')].filter(n=>n.getClientRects().length);
  const bounds=buttons.map(n=>n.getBoundingClientRect()),panel=editor.getBoundingClientRect();
  check(entry.getAttribute('aria-controls')==='body'&&buttons.includes(entry),'expand action missing');
  for(const [i,r] of bounds.entries()){
   check(r.width>=20&&r.height>=20&&r.left>=panel.left-1&&r.right<=panel.right+1,'action clipped '+i);
   for(const s of bounds.slice(i+1))check(r.right<=s.left+1||s.right<=r.left+1||
      r.bottom<=s.top+1||s.bottom<=r.top+1,'overlapping inline actions');
  }
  check(editor.scrollWidth<=editor.clientWidth+1,'horizontal editor overflow');
  const before=JSON.stringify(getDraft()),pages=bodyCheck.fingerprint(),g=letterDoc.generation;
  const signal=signals.length,scroll=[body.scrollTop,editor.scrollTop,desk.scrollTop];
  const selection=position().join(),font=getComputedStyle(body).fontSize;
  const expand=await toggle(true);
  check(font===getComputedStyle(body).fontSize&&selection===position().join(),'format or reverse selection changed');
  const ticket=letterFocus.snapshot();
  check(ticket&&ticket.bold&&ticket.underline&&ticket.color==='FF0000'&&ticket.face==='fzTitle',
        'existing run format not reflected');
  check(letterFocus.release(ticket.id)&&selection===position().join(),'cancelled menu lost selection');
  const beforeScroll=body.scrollTop,max=body.scrollHeight-body.clientHeight,intervals=[];
  check(max>0,'expected scrollable fixture');
  let previous=await frame();
  for(let step=1;step<=8;step++){
   body.scrollTop=max*step/8;
   const next=await frame();intervals.push(next-previous);previous=next;
  }
  check(Math.abs(body.scrollTop-max)<=1,'last line not reachable');
  body.scrollTop=beforeScroll;
  const back=await toggle(false);
  check(position().join()===selection&&!body.closest('[inert]')&&!document.querySelector('.la-muted'),'selection restore');
  check([body.scrollTop,editor.scrollTop,desk.scrollTop].every((v,k)=>Math.abs(v-scroll[k])<2),'scroll restore');
  check(before===JSON.stringify(getDraft())&&g===letterDoc.generation,'view changed draft');
  check(bodyCheck.fingerprint()===pages,'A4 changed on pure toggle');
  const changes=signals.slice(signal).filter(m=>['save','edited'].includes(m[0])).length;
  check(!changes,'pure view change triggered a save or edit');
  return {width:innerWidth,height:innerHeight,actions:bounds.length,dpr:devicePixelRatio,selection,
   changes,expand,back,scrollRange:max,frameIntervalsMs:intervals};
 });
}

async function liveResize(p){
 const small=p.viewportSize();
 const wide={width:1320,height:999};
 const previous=await p.evaluate(()=>({generation:letterDoc.generation,signal:signals.length}));
 await p.setViewportSize(wide);
 assert.equal(await p.evaluate(()=>bodyCheck.enterForResize()),previous.generation);
 await p.setViewportSize(small);
 const expanded=await p.evaluate(()=>bodyCheck.edge(true));
 const back=await p.evaluate(async()=>{
  await bodyCheck.toggle();
  return bodyCheck.edge(false);
 });
 assert.equal(expanded.generation,previous.generation);
 assert.equal(back.generation,previous.generation);
 const writes=await p.evaluate(n=>signals.slice(n).filter(m=>['save','edited'].includes(m[0])),previous.signal);
 assert.deepEqual(writes,[]);
 return {wide,expanded,back};
}

async function watchInput(p,token,expand){
 await p.evaluate(({token,expand})=>{
  const a=$('body'),n=a.value.length;
  a.setSelectionRange(n,n);a.scrollTop=a.scrollHeight;
  const visible=()=>getComputedStyle(document.querySelector('.view')).visibility==='visible';
  if(!visible()||$('sheets').textContent.includes(token))throw Error('invalid measurement baseline');
  window.editProof=new Promise((resolve,reject)=>{
   a.addEventListener('input',()=>{
    const t=performance.now(),sheets=$('sheets');
    const observer=new MutationObserver(()=>{
     if(!sheets.textContent.includes(token))return;
     const update=performance.now()-t;observer.disconnect();clearTimeout(timer);
     const previewVisible=visible();
     requestAnimationFrame(()=>resolve({toPreviewMs:update,toNextFrameMs:performance.now()-t,previewVisible}));
    });
    observer.observe(sheets,{childList:true,subtree:true,characterData:true});
    if(expand)queueMicrotask(()=>{window.entered=letterFocus.toggle()});
    const timer=setTimeout(()=>{observer.disconnect();reject(Error('live preview never reflected input'))},1600);
   },{once:true,capture:true});
  });
 },{token,expand});
}

async function inputAndUndo(p){
 const token='另请复核附图。';
 await watchInput(p,token,true);
 await p.keyboard.insertText(token);
 const proof=await p.evaluate(async()=>{
  const [result,entered]=await Promise.all([editProof,window.entered]);
  const a=$('body');
  if(!entered||!letterFocus.expanded||a.selectionEnd!==a.value.length)throw Error('input followed by expand');
  return result;
 });
 await p.evaluate(()=>bodyCheck.toggle());
 const state=await p.evaluate(async({text,token})=>{
  const a=$('body'),edge=()=>Math.abs(a.scrollHeight-a.clientHeight-a.scrollTop);
  if(a.value!==text+token||edge()>1)throw Error('end-of-letter caret fell outside field after return');
  if(!document.execCommand('undo')||a.value!==text)throw Error('undo across view boundary');
  await bodyCheck.toggle();
  if(!document.execCommand('redo')||a.value!==text+token)throw Error('redo across view boundary');
  const k=a.value.indexOf('第13项');
  if(k<1)throw Error('synthetic middle missing');
  a.setSelectionRange(k,k+4,'backward');
  await bodyCheck.toggle();
  const ratio=a.scrollTop/(a.scrollHeight-a.clientHeight);
  if(a.selectionDirection!=='backward'||a.selectionStart!==k||a.selectionEnd!==k+4||!(ratio>.3&&ratio<.7))
   throw Error('middle selection escaped viewport');
  await bodyCheck.toggle();
  a.setSelectionRange(a.value.length,a.value.length);
  a.scrollTop=a.scrollHeight;
  return {middleScrollRatio:ratio,undoRedo:true};
 },{text:JSON.parse(raw).body,token});
 return {...proof,...state,token};
}

// Drive Chromium's composition protocol, never the system input method. Keep
// marked text in place for longer than the editor's 350ms recovery debounce.
async function composition(context,p,token){
 const cdp=await context.newCDPSession(p);
 const ime=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
 const state=()=>p.evaluate(()=>({
  marked:letterFocus.composing,expanded:letterFocus.expanded,revision:letterDoc.generation,
  ghost:/gongcheng|shigong|zhong/.test($('sheets').textContent),
  cache:JSON.parse(sessionStorage.getItem(KEY)||'{}').body?.slice(-20)||'',
  keyboardFocus:document.activeElement===$('body'),tail:$('body').value.slice(-15)
 }));
 const before=await state();
 assert(before.expanded&&before.keyboardFocus);
 await ime('gongcheng');
 const hiddenDuringComposition=await p.evaluate(async()=>{
  if(letterFocus.snapshot())throw Error('marked text allowed a format command');
  let blocked=false;
  try{letterDoc.begin('ime',letterDoc.generation)}catch{blocked=true}
  if(!blocked)throw Error('draft captured unconfirmed candidate');
  const n=signals.length;
  $('save').click();
  if(ready()||await letterDoc.finishWrites()!==false||signals.slice(n).some(m=>m[0]==='save'))
   throw Error('output, close or save accepted marked text');
  const a=$('body'),at=a.selectionEnd;
  await bodyCheck.toggle();
  if(a!==document.activeElement||at!==a.selectionEnd||!letterFocus.composing)
   throw Error('view switch committed or displaced candidate');
  await new Promise(r=>setTimeout(r,400));
  return Math.abs(a.scrollHeight-a.clientHeight-a.scrollTop);
 });
 assert(hiddenDuringComposition<=1,'marked tail outside editor '+hiddenDuringComposition);
 const during=await state();
 assert(during.marked&&!during.ghost&&during.tail.endsWith('gongcheng')&&!during.cache.includes('gongcheng'));
 assert.equal(during.revision,before.revision);
 await cdp.send('Input.insertText',{text:'工程'});
 const committed=await state();
 assert(!committed.marked&&committed.tail.endsWith(token+'工程'));
 assert.equal(committed.revision,before.revision+1);
 const hiddenAfterCommit=await p.evaluate(()=>{
  const a=$('body');
  if(!ready()||letterFocus.expanded)throw Error('commit did not restore normal editing');
  return Math.abs(a.scrollHeight-a.clientHeight-a.scrollTop);
 });
 assert(hiddenAfterCommit<=1,'confirmed tail outside editor '+hiddenAfterCommit);
 // The new candidate may reach the form before the previous frame paints.
 // Keep the preview visible and require its committed suffix on that frame.
 await watchInput(p,'工程复核',false);
 await Promise.all([cdp.send('Input.insertText',{text:'复核'}),ime('shigong')]);
 const visibleInput=await p.evaluate(()=>editProof);
 assert(visibleInput.previewVisible);
 await p.evaluate(()=>new Promise(r=>setTimeout(r,400)));
 const interrupted=await state();
 assert(interrupted.marked&&!interrupted.ghost&&!interrupted.cache.includes('shigong'));
 await ime('');
 const cancelled=await state();
 assert(!cancelled.marked&&!cancelled.ghost&&cancelled.tail.endsWith(token+'工程复核')&&cancelled.cache.endsWith(token+'工程复核'));
 assert.equal(cancelled.revision,interrupted.revision);
 await p.evaluate(()=>$('body').setSelectionRange(3,3));
 await ime('zhong');
 const base=await p.evaluate(()=>{
  render('body');
  const d=getDraft();
  return [$('body').value.includes('zhong'),d.body.startsWith('请按附件核对'),
   $('sheets').textContent.includes('请按附件核对'),d.marks.body];
 });
 assert.deepEqual(base,[true,true,true,[[2,4,3,'FF0000','fzTitle']]]);
 await ime('');
 assert.equal((await state()).revision,cancelled.revision);
 await cdp.detach();
 await p.evaluate(async()=>{
  const a=$('body');
  await bodyCheck.toggle();
  a.setSelectionRange(a.value.length,a.value.length);
  await bodyCheck.toggle();
 });
 const hiddenAfterReturn=await p.evaluate(()=>{
  const a=$('body');
  if(a!==document.activeElement||a.selectionEnd!==a.value.length||a.selectionStart!==a.selectionEnd)
   throw Error('tail caret missing');
  return Math.abs(a.scrollHeight-a.clientHeight-a.scrollTop);
 });
 assert(hiddenAfterReturn<=1,'text after last visible line '+hiddenAfterReturn);
 return {before:before.revision,marked:during.revision,committed:committed.revision,
  pendingCancel:interrupted.revision,cancelled:cancelled.revision,cacheClean:true,blockedOutput:true,
  visibleInput,stableMarkedStyle:true,hiddenDuringComposition,hiddenAfterCommit,hiddenAfterReturn};
}

async function capture(p){
 const snap=await p.evaluate(()=>{
  const owner='headless-only',version=letterDoc.generation;
  const [actual,size]=letterDoc.begin(owner,version);
  let raw='',parts=0;
  while(raw.length<size){
   const next=letterDoc.next(owner);
   if(!next||next.length>192*1024)throw Error('invalid document chunk');
   raw+=next;parts++;
  }
  if(actual!==version||!letterDoc.end(owner)||raw.length!==size)throw Error('inconsistent snapshot');
  return {raw,parts,version};
 });
 assert(snap.parts>1);
 return snap;
}

async function exportFile(p,name){
 const result=await p.evaluate(async()=>{
  const t=performance.now(),data=await bodyCheck.encoded();
  return {ms:performance.now()-t,data};
 });
 const bytes=Buffer.from(result.data,'base64');
 fs.writeFileSync(path.join(out,name+'.docx'),bytes,{flag:'wx'});
 return {name,ms:result.ms,bytes:bytes.length,sha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex')};
}


// Work only on the reopened in-memory copy after both Word exports. A cancelled
// candidate must leave the last formatting undo step and its selection intact.
async function styleAtCaret({context,p}){
 const cdp=await context.newCDPSession(p);
 const mark=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
 const before=await p.evaluate(async()=>{
  const a=$('body');
  await bodyCheck.toggle();
  const format=pos=>{
   if(pos!==undefined)a.setSelectionRange(pos,pos);
   const state=letterFocus.snapshot();
   if(!state||!letterFocus.release(state.id))throw Error('style unavailable');
   return [state.bold,state.underline,state.color,state.face];
  };
  const edge=[format(2),format(3),format(4)];
  if(!letterFocus.apply(letterFocus.snapshot().id,'clear'))throw Error('clear refused');
  edge.push(format());
  if(letterDoc.generation!==0)throw Error('caret-only style wrote a draft');
  a.setSelectionRange(5,7,'backward');
  if(!letterFocus.apply(letterFocus.snapshot().id,'bold'))throw Error('format failed');
  a.setSelectionRange(6,6);
  return {edge,revision:letterDoc.generation};
 });
 const plain=[false,false,'',''],styled=[true,true,'FF0000','fzTitle'];
 assert.deepEqual(before.edge,[plain,styled,styled,plain]);
 assert.equal(before.revision,1);
 await mark('xiao');
 await mark('');
 const undo=await p.evaluate(async()=>{
  await bodyCheck.toggle();
  const a=$('body'),start=letterDoc.generation;
  const key=redo=>{
   const e=new KeyboardEvent('keydown',{key:'z',shiftKey:redo,metaKey:true,bubbles:true,cancelable:true});
   a.dispatchEvent(e);
   if(!e.defaultPrevented)throw Error('cancelled candidate consumed formatting history');
   return [a.selectionStart,a.selectionEnd,a.selectionDirection,getDraft().marks.body];
  };
  const prev=key(false);
  await bodyCheck.toggle();
  return {start,prev,next:key(true),end:letterDoc.generation};
 });
 const original=[2,4,3,'FF0000','fzTitle'];
 assert.deepEqual(undo,{start:1,prev:[5,7,'backward',[original]],
  next:[5,7,'backward',[original,[5,7,1,'']]],end:3});
 await p.evaluate(()=>{
  $('body').setSelectionRange(4,4);
  if(!letterFocus.apply(letterFocus.snapshot().id,'clear'))throw Error('clear failed');
 });
 await mark('hou');
 await cdp.send('Input.insertText',{text:'后'});
 const cleared=await p.evaluate(()=>{
  const a=$('body'),v=[letterDoc.generation,getDraft().marks.body];
  // Replace a different range immediately, before selectionchange may fire.
  a.setSelectionRange(2,4,'backward');
  return v;
 });
 assert.deepEqual(cleared,[4,[original,[6,8,1,'']]]);
 await mark('tuzhi');
 await cdp.send('Input.insertText',{text:'附图一'});
 const next=await p.evaluate(()=>{
  const d=getDraft();
  return [letterDoc.generation,d.body.slice(0,8),d.marks.body];
 });
 assert.deepEqual(next,[5,'请按附图一后核对',[[2,5,3,'FF0000','fzTitle'],[7,9,1,'']]]);
 await cdp.detach();
 return {edge:before.edge,undo,cleared,replace:next};
}

async function checkNotice(browser){
 const {context,p}=await start(browser,2,'');
 const cdp=await context.newCDPSession(p);
 const generation=await p.evaluate(async()=>{
  const a=$('docBody');
  if(a.value!==''||!await letterFocus.toggle())throw Error('blank notice not editable');
  const s=letterFocus.snapshot();
  if(!s?.project||s.photos||!letterFocus.release(s.id))throw Error('notice actions');
  return letterDoc.generation;
 });
 await cdp.send('Input.imeSetComposition',{text:'tongzhi',selectionStart:7,selectionEnd:7});
 await p.evaluate(async()=>{
  await bodyCheck.toggle();
  projectUI.render('docBody');
  if(projectUI.get().body!==''||$('sheets').textContent.includes('tongzhi'))throw Error('notice included candidate');
  await bodyCheck.toggle();
  await new Promise(r=>setTimeout(r,400));
 });
 const marked=await p.evaluate(()=>[letterFocus.composing,letterDoc.generation,
  Object.values(sessionStorage).some(v=>v.includes('tongzhi'))]);
 assert.deepEqual(marked,[true,generation,false]);
 await cdp.send('Input.insertText',{text:'通知'});
 const done=await p.evaluate(async()=>{
  await bodyCheck.toggle();
  const ok=projectUI.flush();
  return [letterFocus.composing,letterDoc.generation,projectUI.get().body,ok,
   Object.values(sessionStorage).some(v=>v.includes('"body":"通知"'))];
 });
 assert.deepEqual(done,[false,generation+1,'通知',true,true]);
 await cdp.detach();
 await context.close();
 return {kind:'对外通知',marked:marked[1],committed:done[1],noPhotoButton:true,cacheClean:true};
}

main(async browser=>{
 const dirs=x=>path.join(out,x);
 const proof={host:'dedicated Chromium headless shell, simulated AppKit bridge',version:browser.version(),views:[],exports:[]};
 const first=await start(browser,1);
 proof.views.push(await geometry(first.p));
 proof.input=await inputAndUndo(first.p);
 proof.composition=await composition(first.context,first.p,proof.input.token);
 const snap=await capture(first.p);
 const draft=JSON.parse(snap.raw),initial=JSON.parse(raw);
 assert.equal(draft.body,initial.body+proof.input.token+'工程复核');
 assert.deepEqual(draft.marks,initial.marks);
 assert.deepEqual(draft.blocks,initial.blocks);
 assert.deepEqual(draft.attachment,initial.attachment);
 fs.writeFileSync(dirs('Long.letterdoc'),snap.raw,{flag:'wx'});
 proof.pages=first.opened.pages;
 proof.parts=snap.parts;
 proof.exports.push(await exportFile(first.p,'Before'));
 await first.context.close();
 const reopened=await start(browser,2,fs.readFileSync(dirs('Long.letterdoc'),'utf8'));
 assert.equal(reopened.opened.pages,proof.pages);
 proof.views.push(await geometry(reopened.p));
 proof.resize=await liveResize(reopened.p);
 const recovered=await capture(reopened.p);
 assert.deepEqual(JSON.parse(recovered.raw),draft);
 assert.equal(recovered.version,0,'pure view switch edited recovered draft');
 proof.exports.push(await exportFile(reopened.p,'Reopen'));
 proof.style=await styleAtCaret(reopened);
 await reopened.context.close();
 proof.notice=await checkNotice(browser);
 assert.deepEqual(errors,[]);
 const report=execFileSync('python3',['-B',path.join(tests,'check_word.py'),out],{encoding:'utf8'});
 console.log(report.trim());
 proof.package=JSON.parse(report.trim().split('\n').pop());
 proof.identicalZip=proof.exports[0].sha256===proof.exports[1].sha256;
 const json=JSON.stringify(proof,(k,v)=>typeof v==='number'?Number(v.toFixed(3)):v,2);
 fs.writeFileSync(dirs('editor.json'),json+'\n',{flag:'wx'});
 console.log('PASS same body, undo and redo, marked text, cache, A4 and DOCX');
 console.log('Visible preview DOM ms',proof.composition.visibleInput.toPreviewMs,
  'input during switch ms',proof.input.toPreviewMs,'toggle layout ms',proof.views.map(v=>[v.expand.layoutMs,v.back.layoutMs]));

}).catch(e=>{console.error(e.message.split('\n').filter(x=>x.length<300).slice(0,15).join('\n'),errors.slice(0,3));process.exitCode=1});
