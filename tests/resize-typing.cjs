'use strict';
// Chromium's own composition events under a changing viewport. This exercises
// the installed Edge engine without switching a user's actual IME or window.
require('./hosted-only.cjs');
const assert=require('node:assert/strict');

// The reference contains only a textarea, with no editor event handlers.
// Use the same CDP path to distinguish a Chromium signal from app behavior.
async function baselineComposition(owner){
 const control=await owner.context().browser().newPage({offline:true});
 try{
  await control.setViewportSize({width:1420,height:960});
  await control.setContent('<!doctype html><meta charset="utf-8"><textarea></textarea>');
  await control.evaluate(()=>{
   const el=document.querySelector('textarea');
   el.focus();
   window.controlEvents=[];
   for(const type of ['compositionstart','compositionend','input'])el.addEventListener(type,e=>{
    window.controlEvents.push({type:e.type,trusted:e.isTrusted});
   });
  });
  const cdp=await control.context().newCDPSession(control);
  try{
   const mark=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
   await mark('fu');
   await control.setViewportSize({width:1260,height:765});
   await mark('fuhe');
   await control.setViewportSize({width:970,height:671});
   await cdp.send('Input.insertText',{text:'复核'});
   await mark('quxiao');
   await control.setViewportSize({width:1510,height:873});
   await mark('');
   const result=await control.evaluate(()=>({events:window.controlEvents,text:document.querySelector('textarea').value}));
   assert.equal(result.text,'复核');
   console.log('Blank composition reference',JSON.stringify(result.events));
   return result.events;
  }finally{await cdp.detach()}
 }finally{await control.close()}
}

// The same Edge build can report isTrusted=false for compositionend even
// on a blank textarea. Keep the original trusted-event check independent
// of the CDP behavior check. A blocked origin check is never native IME proof.
function trustedComposition(cancelled){
 assert.ok(cancelled.events.every(e=>e.trusted),'untrusted composition event');
}

function checkCompositionOrigin(reference,trace,cancelled){
 const types=['compositionstart','input','input','input','compositionend',
  'compositionstart','input','input','compositionend'];
 assert.deepEqual(reference.map(e=>e.type),types,'unexpected blank textarea sequence');
 assert.deepEqual(trace,reference,'editor changed the event sequence or origin');
 assert.deepEqual(cancelled.events,trace.filter(e=>e.type!=='input'));
 const inputEvents=trace.filter(e=>e.type==='input');
 assert.ok(inputEvents.length>=4&&inputEvents.every(e=>e.trusted),'untrusted edits');
 const ends=reference.filter(e=>e.type==='compositionend');
 assert.ok(reference.every(e=>e.trusted||e.type==='compositionend'),'untrusted input on control');
 if(ends.every(e=>e.trusted))return trustedComposition(cancelled);
 assert.deepEqual(ends.map(e=>e.trusted),[false,false],'inconsistent Edge control');
 // A synthetic test may not claim the stronger capability. Require proof that
 // the strict gate still rejects this trace, and fail when explicitly requested.
 assert.throws(()=>trustedComposition(cancelled),/untrusted composition event/);
 const note='BLOCKED: Edge reported untrusted compositionend on both the blank control and the editor. Physical Win10 IME untested.';
 console.log('::warning title=Composition origin::'+note);
 if(process.env.GITHUB_STEP_SUMMARY)require('node:fs').appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\n'+note+'\n');
 if(process.argv.includes('--require-trusted-composition'))trustedComposition(cancelled);
}

async function composeWhileResizing(page){
 const reference=await baselineComposition(page);
 const cdp=await page.context().newCDPSession(page);
 const start=await page.evaluate(()=>{
  const field=$('body');
  field.focus({preventScroll:true});
  field.setSelectionRange(field.value.length,field.value.length);
  const events=window.__resizeEvents=[];
  const trace=window.__resizeTrace=[];
  for(const type of ['compositionstart','compositionend','input'])field.addEventListener(type,e=>{
   trace.push({type:e.type,trusted:e.isTrusted});
  });
  for(const type of ['compositionstart','compositionend'])field.addEventListener(type,e=>{
   events.push({type:e.type,trusted:e.isTrusted});
  });
  return field.value;
 });
 const marked=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
 const resize=async(width,height)=>{
  await page.setViewportSize({width,height});
  await page.evaluate(async()=>{
   for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);
  });
 };
 const read=()=>page.evaluate(()=>{
  const field=$('body'),desk=$('desk'),sheet=$('sheets').querySelector('.paper'),style=getComputedStyle(desk);
  const ideal=Math.min(1.14*sheet.offsetWidth,desk.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-2);
  return {text:field.value,focus:field===document.activeElement,range:[field.selectionStart,field.selectionEnd],
   draft:getDraft().body,preview:[...$('sheets').querySelectorAll('[data-offset]')].map(p=>p.textContent).join('\n'),
   error:Math.abs(sheet.getBoundingClientRect().width-ideal),events:window.__resizeEvents};
 });
 const check=(state,text,committed)=>{
  assert.ok(state.focus,'composition lost focus');
  assert.equal(state.text,text);
  assert.ok(state.error<1,'paper failed to follow a viewport change during composition');
  if(committed){
   assert.equal(state.draft,text,'committed text missing from draft');
   assert.equal(state.preview,text,'committed text missing from preview');
   assert.deepEqual(state.range,[text.length,text.length]);
  }
 };
 try{
  await marked('fu');
  await resize(1260,765);
  check(await read(),start+'fu',false);
  await marked('fuhe');
  await resize(970,671);
  const pending=await read();
  check(pending,start+'fuhe',false);
  assert.deepEqual(pending.events,[{type:'compositionstart',trusted:true}]);
  await cdp.send('Input.insertText',{text:'复核'});
  // No extra key, focus change or resize to force the final preview.
  await page.waitForFunction(want=>[...document.querySelectorAll('#sheets [data-offset]')].map(p=>p.textContent).join('\n')===want,start+'复核',{timeout:3000});
  const committed=await read();
  check(committed,start+'复核',true);
  assert.deepEqual(committed.events.map(e=>e.type),['compositionstart','compositionend']);
  await marked('quxiao');
  await resize(1510,873);
  check(await read(),start+'复核quxiao',false);
  await marked('');
  await page.waitForFunction(want=>[...document.querySelectorAll('#sheets [data-offset]')].map(p=>p.textContent).join('\n')===want,start+'复核',{timeout:3000});
  const cancelled=await read();
  check(cancelled,start+'复核',true);
  assert.deepEqual(cancelled.events.map(e=>e.type),['compositionstart','compositionend','compositionstart','compositionend']);
  console.log('Edge composition trace',JSON.stringify(cancelled.events));
  const trace=await page.evaluate(()=>window.__resizeTrace);
  console.log('Editor composition reference',JSON.stringify(trace));
  checkCompositionOrigin(reference,trace,cancelled);
  console.log('PASS Edge CDP composition across viewport changes, commit, cancellation, focus, caret and unforced preview');
 }finally{await cdp.detach()}
}

// Exercise the real DOCX worker. Simulate one missing transferred Blob after
// dispatch, then change the editor and verify the snapshot already exporting.
async function recoverOnePhoto(page){
 const check=await page.evaluate(async()=>{
  const canvas=document.createElement('canvas');
  canvas.width=120;canvas.height=80;
  const context=canvas.getContext('2d');
  const images=Array.from({length:4},(_,i)=>{
   context.fillStyle='rgb(18,45,'+(60+i*41)+')';
   context.fillRect(0,0,120,80);
   return canvas.toDataURL(i%2?'image/jpeg':'image/png');
  });
  const labels=images.map((_,i)=>'合成图注'+(i+1));
  const field=$('body'),before=field.value;
  const blocks=images.map((url,i)=>({kind:'photo',caption:labels[i],pics:[{url,w:120,h:80}]}));
  restore({...getDraft(),blocks,embed:false});
  clearTimeout(storeTimer);
  await thumbnails;
  const original=Worker.prototype.postMessage,requests=[];
  let submitted=0,file;
  try{
   Worker.prototype.postMessage=function(task,...rest){
    if(task.model){
     submitted++;
     const corrupt=task.model.blocks[2].pics[0].url;
     if(!(corrupt.imageBlob instanceof Blob)||!corrupt.byteLength)throw Error('no source Blob');
     corrupt.imageBlob=new Blob([]);
    }
    if(task.token&&typeof task.bytes==='string'&&task.bytes.startsWith('data:image/'))requests.push(images.indexOf(task.bytes));
    return original.call(this,task,...rest);
   };
   const writing=docx(model());
   // Simulate additional changes in the same turn. No old reply may fetch
   // the updated picture or apply the old text back to the form.
   field.value=before+'后续编辑';
   blocks[2].caption='后改图注';
   blocks[2].pics[0].url=images[3];
   field.dispatchEvent(new Event('input',{bubbles:true}));
   file=await writing;
  }finally{Worker.prototype.postMessage=original}
  const archive=await wordArchive.open(new File([file],'合成同稿.docx'));
  const paras=[...archive.doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','p')];
  const rows=paras.map(p=>[...p.getElementsByTagNameNS('*','t')].map(n=>n.textContent).join(''));
  const body=before.split('\n'),at=rows.indexOf(body[0]);
  if(at<0||rows.slice(at,at+body.length).join('\n')!==before||rows.some(s=>s.includes('后续编辑')||s.includes('后改图注')))throw Error('mixed document snapshots');
  if(getDraft().body!==before+'后续编辑')throw Error('late export discarded the edit');
  const paths=new Set();
  for(let i=0;i<images.length;i++){
   const row=at+body.length+2*i,pictures=paras[row].getElementsByTagNameNS('*','blip');
   if(pictures.length!==1||rows[row+1]!==labels[i])throw Error('incorrect photo or caption position');
   const id=pictures[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','embed');
   const path=archive.rels.get(id),bytes=await archive.resource(path),raw=atob(images[i].split(',')[1]);
   if(!path||bytes.length!==raw.length||!bytes.every((b,j)=>b===raw.charCodeAt(j)))throw Error('photo bytes changed');
   paths.add(path);
  }
  return {worker:exportThread.running,submitted,requests,verified:paths.size};
 });
 assert.deepEqual(check,{worker:true,submitted:1,requests:[2],verified:4});
 console.log('PASS export while editing, one snapshot, only image 3 recovered, four originals and captions intact');
}

module.exports=async page=>{
 const failures=[];
 for(const exercise of [composeWhileResizing,recoverOnePhoto]){
  try{await exercise(page)}
  catch(e){console.error('FAILED '+exercise.name,e);failures.push(e)}
 }
 if(failures.length)throw new AggregateError(failures,'interaction regressions');
};
