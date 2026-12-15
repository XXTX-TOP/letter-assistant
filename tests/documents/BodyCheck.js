// Shared by the isolated WebKit fixture and the offline headless editor check.
(() => {
 const body=$('body'),editor=document.querySelector('.editor'),desk=$('desk');
 const text='请按附件核对四个位置。📄\n'+Array.from({length:24},(_,i)=>
  (i+1)+'、现场项目第'+(i+1)+'项。收到记录后，请逐项复核证据、登记材料并确认下一次检查的时间。').join('\n');
 const check=(value,msg)=>{if(!value)throw Error(msg)};
 const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 function fill(){
  for(const [field,val] of Object.entries({subject:'关于核对工程附图的函',to:'示例收文部门',org:'示例单位',
   branch:'测试分部',seq:'018',body:text,closing:'请复核后回复。'})){
   const node=$(field);node.value=val;node.dispatchEvent(new Event('input',{bubbles:true}));
  }
  body.focus();body.setSelectionRange(2,4,'backward');
  cancelAnimationFrame(renderTimer);render();
  check(getDraft().body===text,'fixture fill');
  return letterDoc.generation;
 }
 const fingerprint=()=>JSON.stringify([...document.querySelectorAll('#sheets .paper')].map(p=>
   [p.offsetWidth,p.offsetHeight,p.textContent,[...p.querySelectorAll('img')].map(img=>[img.width,img.height])]));
 async function stable(){
  await songReady;
  await document.fonts.ready;
  await tick();
  const images=[...document.querySelectorAll('#sheets .paper img')];
  for(const img of images)img.loading='eager';
  await Promise.all(images.map(img=>img.decode()));
  await tick();
  return fingerprint();
 }
 async function toggle(){
  const result=await letterFocus.toggle();await tick();
  check(result,'toggle refused');
 }
 async function enterForResize(){
  await stable();
  body.scrollIntoView({block:'center'});body.focus();
  body.setSelectionRange(body.value.length,body.value.length);
  body.scrollTop=body.scrollHeight;
  await toggle();
  return letterDoc.generation;
 }
 async function edge(expanded){
  await tick();
  const gap=Math.abs(body.scrollHeight-body.clientHeight-body.scrollTop);
  const rect=body.getBoundingClientRect(),panel=editor.getBoundingClientRect();
  const clipped=expanded?0:Math.max(0,rect.bottom-panel.bottom,panel.top-rect.top);
  check(body===document.activeElement&&body===$('body')&&expanded===letterFocus.expanded,
        'resize displaced the editor');
  check(body.selectionStart===body.value.length&&body.selectionEnd===body.value.length,'resize moved caret');
  check(gap<=1&&clipped<=1,'resize hid last line '+gap+' or field '+clipped);
  return {width:innerWidth,height:innerHeight,scale:devicePixelRatio,caret:body.selectionEnd,
   gap,clipped,generation:letterDoc.generation};
 }
 let baseline;
 async function expand(){
  await stable();
  check(document.querySelectorAll('button.la-expand').length===2,'both surfaces');
  baseline={json:JSON.stringify(getDraft()),g:letterDoc.generation,pages:fingerprint(),
   top:editor.scrollTop,desk:desk.scrollTop,font:getComputedStyle(body).fontSize};
  check(JSON.parse(baseline.pages).length>1,'fixture is not multipage');
  await toggle();
  const box=body.getBoundingClientRect();
  check(letterFocus.expanded&&body===$('body')&&document.activeElement===body,'expanded input identity');
  check(body.selectionStart===2&&body.selectionEnd===4&&body.selectionDirection==='backward','expanded selection');
  check(getComputedStyle(body).fontSize===baseline.font,'font size changed');
  check(box.height>=innerHeight-2&&box.width>=innerWidth-2,'field did not fill pane '+[box.width,box.height,innerWidth,innerHeight]);
  check(getComputedStyle(document.querySelector('.view')).visibility==='hidden','paper still visible');
  check(!body.closest('[inert]'),'field is inert');
  return [Math.round(box.width),Math.round(box.height),JSON.parse(baseline.pages).length].join(' / ');
 }
 async function back(){
  await toggle();
  check(!letterFocus.expanded&&body===$('body')&&document.activeElement===body,'normal editor');
  check(body.selectionStart===2&&body.selectionEnd===4&&body.selectionDirection==='backward','returned selection');
  check(baseline.json===JSON.stringify(getDraft())&&baseline.g===letterDoc.generation,'pure toggle mutated draft');
  check(baseline.pages===fingerprint(),'A4 changed on return');
  check(!document.querySelector('.la-muted')&&!body.closest('[inert]'),'muted regions leaked');
  check(Math.abs(editor.scrollTop-baseline.top)<3,'original scroll displaced '+editor.scrollTop+'/'+baseline.top);
  return 'restored';
 }
 async function editing(){
  await toggle();
  const g=letterDoc.generation;
  let token=letterFocus.snapshot();
  check(!!token,'selection unavailable');letterFocus.release(token.id);
  check(letterDoc.generation===g,'menu cancellation modified document');
  for(const [cmd,value] of [['bold'],['underline'],['color','FF0000'],['font',officeFaces.list[0].id]]){
   token=letterFocus.snapshot();check(letterFocus.apply(token.id,cmd,value),'style '+cmd);
  }
  token=letterFocus.snapshot();
  check(token.bold&&token.underline&&token.color==='FF0000'&&token.face===officeFaces.list[0].id,'selection format state');
  check(body.selectionDirection==='backward'&&body===document.activeElement,'format lost focus/selection');
  letterFocus.release(token.id);
  await toggle();await toggle();
  const z=()=>body.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'z',metaKey:true}));
  z();check(!formatUI.selectionFace(),'mark undo');
  body.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'z',metaKey:true,shiftKey:true}));
  check(formatUI.selectionFace()===officeFaces.list[0].id,'mark redo');
  body.setSelectionRange(5,7);
  token=letterFocus.snapshot();check(!token.bold&&!token.underline&&!token.color,'new range inherited old marks');
  body.setSelectionRange(8,9);
  check(!letterFocus.apply(token.id,'clear'),'stale selection accepted');
  body.setSelectionRange(body.value.length,body.value.length);
  token=letterFocus.snapshot();
  check(letterFocus.apply(token.id,'bullet')&&body.value.endsWith('\n• '),'list prefix');
  await toggle();check(document.execCommand('undo')&&body.value===text,'native text undo after exit');
  check(document.execCommand('redo')&&body.value.endsWith('\n• '),'native text redo');
  check(document.execCommand('undo')&&body.value===text,'restore long body');
  await toggle();
  body.dispatchEvent(new CompositionEvent('compositionstart',{data:'ni',bubbles:true}));
  const before=selection(),g2=letterDoc.generation;
  body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,bubbles:true}));
  check(letterFocus.expanded&&!letterFocus.snapshot(),'IME escape or menu intercepted');
  await toggle();await toggle();
  check(before===selection()&&g2===letterDoc.generation&&letterFocus.composing,'marked edit changed');
  body.dispatchEvent(new CompositionEvent('compositionend',{data:'',bubbles:true}));
  check(!letterFocus.composing,'composition flag');
  return 'styles, undo, redo, simulated IME';
 }
 const selection=()=>[body.selectionStart,body.selectionEnd,body.selectionDirection].join();
 async function checkWorker(){
  const code='onmessage=async e=>{try{const buf=await e.data.slice(0,e.data.size).arrayBuffer();postMessage(buf.byteLength)}catch(err){postMessage(err.name+" "+err.message)}}';
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  const worker=new Worker(url),photo=photoSource(blocks[1].pics[0].url);
  try{
   const local=(await photo.arrayBuffer()).byteLength;
   const remote=await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=reject;worker.postMessage(photo)});
   return 'local '+local+' worker '+remote;
  }finally{worker.terminate();URL.revokeObjectURL(url)}
 }
 async function encoded(){
  cancelAnimationFrame(renderTimer);render();
  await tick();
  const file=await docx(model());
  const data=await new Promise((resolve,reject)=>{
   const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);
  });
  return data.split(',')[1];
 }
 window.bodyCheck={fill,expand,back,editing,toggle,fingerprint,stable,encoded,checkWorker,enterForResize,edge};
})();
