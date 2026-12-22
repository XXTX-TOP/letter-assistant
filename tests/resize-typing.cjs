'use strict';
// Chromium's own composition events under a changing viewport. This exercises
// the installed Edge engine without switching a user's actual IME or window.
require('./hosted-only.cjs');
const assert=require('node:assert/strict');

async function composeWhileResizing(page){
 const cdp=await page.context().newCDPSession(page);
 const start=await page.evaluate(()=>{
  const field=$('body');
  field.focus({preventScroll:true});
  field.setSelectionRange(field.value.length,field.value.length);
  const events=window.__resizeEvents=[];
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
  assert.ok(cancelled.events.every(e=>e.trusted),'untrusted composition event');
  console.log('PASS Edge composition across viewport changes, commit, cancellation, focus, caret and unforced preview');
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
