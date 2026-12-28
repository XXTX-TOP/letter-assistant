// Real TextKit sheet and WebKit editor on a disposable Mac VM.
// No system events. Text input uses the responder. Keys and clicks stay in this test app.
const report = {passed:false, visibleWebView:false, physicalDisplay:null, systemIME:null,
 input:'NSTextInputClient / TextKit 2', phases:[]};
let phase='init';
const check=(ok,what)=>{ if(!ok)throw Error(what) };
const native=op=>globalThis.webkit.messageHandlers.fixtureBody.postMessage(op);
const run=async op=>{phase=op;check(await native(op)===true,'native '+op);report.phases.push(op)};
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const frame=()=>new Promise(done=>requestAnimationFrame(done));
async function wait(test,label){
 const until=performance.now()+5000;
 while(!await test()){
  check(performance.now()<until,'timeout '+label);
  await pause(35);
 }
}
try{
 check(hosted&&document.documentElement.classList.contains('macOffice'),'isolated macOS editor');
 await songReady;await document.fonts.ready;
 const field=$('body'),button=$('nativeBodyOpen'),paper=$('sheets');
 check(button&&button.isConnected&&globalThis.letterNativeBody,'bridge');
 const original='甲𠮷旧稿乙', next='甲𠮷新乙';
 function load(){
  restore({subject:'合成原生输入复验',to:'模拟收文组',body:original,org:'虚构单位',branch:'测试组',
           date:'2026-01-02',closing:'特此函告。',seq:'1',embed:false,blocks:[]});
  remember();
  field.focus({preventScroll:true});field.setSelectionRange(3,5);
 }
 load();
 const initial=getDraft(),startRevision=revision;
 const same=(obj,text)=>JSON.stringify(obj)===JSON.stringify({...initial,body:text});
 const saved=text=>same(JSON.parse(localStorage.getItem(KEY)||'null'),text);
 const painted=text=>{
  const rows=paper.querySelectorAll('[data-offset]');
  return rows.length===1&&rows[0].textContent===text&&rows[0].getBoundingClientRect().height>0;
 };
 const good=(text,n)=>revision===startRevision+n&&field.value===text&&same(getDraft(),text)&&painted(text);
 const changes=[];
 field.addEventListener('input',()=>changes.push(field.value));
 let leaked=false;
 const observer=new MutationObserver(()=>{if(paper.textContent.includes('xin'))leaked=true});
 observer.observe(paper,{subtree:true,childList:true,characterData:true});
 check(good(original,0)&&saved(original),'fixture startup');
 async function open(){
  phase='open';
  button.click();
  await wait(()=>button.disabled,'button locked');
  await pause(450);
  await run('ready');
  report.visibleWebView=true;
 }
 async function settled(n,text){
  phase='settled '+n;
  await wait(async()=>{
   const s=await native('sync');
   check(!s.blocked,'unexpected sync interruption');
   return s.n===n&&s.settled&&good(text,n)&&saved(text);
  },'preview + draft '+n);
  check(changes.length===n&&changes[n-1]===text,'single delivery '+n);
  report.phases.push('draft '+n);
 }
 await open();
 await run('find');
 check(changes.length===0&&good(original,0)&&saved(original),'find changed the letter');
 await run('mark');await run('find-marked');await pause(430);
 check(!leaked&&changes.length===0&&good(original,0)&&saved(original),'preedit leaked');
 await run('cancel');
 await run('mark');
 const t=performance.now();
 const shown=new Promise(resolve=>{
  const watch=new MutationObserver(()=>{
   if(painted(next)){watch.disconnect();requestAnimationFrame(()=>resolve(performance.now()-t))}
  });
  watch.observe(paper,{childList:true,characterData:true,subtree:true});
 });
 await run('commit');
 await settled(1,next);
 const ms=await Promise.race([shown,pause(1000).then(()=>null)]);
 check(ms!==null,'preview frame');
 report.testDispatchToPreviewFrameMs=Math.round(ms*100)/100;
 await run('snap');
 await run('undo');await settled(2,original);
 await run('redo');await settled(3,next);
 await run('double');await settled(5,'甲𠮷新一二乙');
 await run('done');await wait(()=>native('closed'),'close');
 check(!button.disabled&&field.selectionStart===6&&field.selectionEnd===6&&document.activeElement===field,'restored web caret');
 check(!leaked&&changes.join('|')===[next,original,next,'甲𠮷新一乙','甲𠮷新一二乙'].join('|'),'revision history');
 // Compare the actual sheet frame in the disposable Mac desktop with
 // the real A4 pane in WebKit. A passing text assertion alone cannot prove
 // that the user can see the result on the right.
 report.sideBySide=[];
 async function openSide(other){
  const opener=$(other?'nativeDocBodySide':'nativeBodySide');
  const plain=other?$('nativeDocBodyOpen'):button;
  check(opener&&opener.getClientRects().length&&!opener.disabled,'missing side entry');
  opener.click();
  await wait(()=>opener.disabled&&plain.disabled,'side session');
  await pause(450);
  await run('ready');
  const box=await native('side-frame');
  const view=document.querySelector('main .view').getBoundingClientRect();
  const work={...box,previewLeft:view.left,previewWidth:view.width,webWidth:innerWidth};
  report.sideBySide.push(work);
  check(Math.abs(box.width-innerWidth)<2&&box.left>=0&&box.right<=view.left&&
        box.right-box.left>=380&&box.bottom>=-1&&box.input&&box.controls&&
        view.width>=300&&view.right<=innerWidth+1,'side overlap '+JSON.stringify(work));
  check(!await globalThis.letterNativeBody.openCurrent(),'second editor during side session');
  return async()=>{
   await run('done');await wait(()=>native('closed'),'side close');
   check(!plain.disabled&&!opener.disabled&&!document.documentElement.classList.contains('nativeBodySide'),
         'side session not released');
  };
 }
 load();
 const closeLetter=await openSide(false),rev=revision;
 await run('mark');await run('find-marked');await pause(280);
 check(!leaked&&field.value===original&&revision===rev,'side preedit leaked');
 await run('commit');
 await wait(async()=>{const s=await native('sync');return s.n===1&&s.settled&&!s.blocked&&
    painted(next)&&saved(next)&&revision===rev+1},'side confirmed preview and autosave');
 await closeLetter();
 check(document.activeElement===field&&field.selectionStart===4&&field.selectionEnd===4,'side caret');
 report.phases.push('side letter synced and visible');
 // The Edit menu must reach the very same side session without a
 // button click. Opening and immediately closing must not write the draft.
 load();
 const menuRevision=revision;
 await run('menu-side');
 await wait(()=>button.disabled&&document.documentElement.classList.contains('nativeBodySide'),'split command');
 await pause(450);await run('ready');
 check((await native('side-frame')).right<=document.querySelector('main .view').getBoundingClientRect().left,
       'split menu covered the preview');
 await closeLetter();
 check(revision===menuRevision&&field.value===original&&field.selectionStart===3&&field.selectionEnd===5,
       'split menu changed the draft');
 // Exercise the production sheet and the same TextKit body in the
 // split column. Suggestions remain overlays until a deliberate Tab.
 for(const split of [false,true]){
  const seed='合成稿。\n'.repeat(42)+'档案中有消防水泵运行记录。\n请先调取';
  load();
  field.value=seed;field.setSelectionRange(seed.length,seed.length);
  field.dispatchEvent(new Event('input',{bubbles:true}));
  const base=revision,mark=changes.length;
  const intact=(n,text)=>revision===base+n&&changes.length===mark+n&&field.value===text&&
   same(getDraft(),text)&&saved(text)&&
   [...paper.querySelectorAll('[data-offset]')].map(node=>node.textContent).join('')===text.replaceAll('\n','');
  await wait(()=>intact(0,seed),'establish synthetic completion draft');
  const opener=split?$('nativeBodySide'):button;
  opener.click();await wait(()=>opener.disabled,'hint body opened');
  await wait(()=>native('hint-ready'),'hint key editor and strict receipt shape');
  async function synced(n,end,suffix='',marked=false){
   await wait(async()=>{
    const s=await native('sync');
    check(!s.blocked,'offer disrupted normal synchronization');
    return s.n===n&&s.settled===!marked&&intact(n,seed+end)&&await native('hint-visible')===suffix;
   },'confirmed body, preview, draft and visible suffix '+n);
  }
  await run('hint-late');await synced(1,'消','',true);
  await run('hint-cancel-late');await synced(1,'消');
  await run('hint-start');await synced(2,'');
  await run('hint-commit');await synced(3,'消','防水泵运行记录');
  await run('hint-escape');await synced(3,'消');
  await run('hint-next');await synced(4,'消防','水泵运行记录');
  await run('hint-scroll');await synced(4,'消防');
  await run('hint-final');await synced(5,'消防水泵','运行记录');
  await run(split?'hint-split-picture':'hint-sheet-picture');
  await run('hint-tab');await synced(6,'消防水泵运行记录');
  await run('hint-undo');await synced(7,'消防水泵');
  await run('hint-inactive');await synced(7,'消防水泵');
  await run('hint-redo');await synced(8,'消防水泵运行记录');
  await run('hint-menu-undo');await synced(9,'消防水泵');
  await run('done');await wait(()=>native('closed'),'hint sheet closed');
  check(intact(9,seed+'消防水泵')&&!opener.disabled,'closing changed the body');
  report.phases.push((split?'split':'sheet')+' confirmed only, stale mark, scroll, Esc, Tab, undo, redo, menu undo');
 }
 // The settings belong to this page only. Neither surface may quietly
 // choose the first alternative or change the preview before acceptance.
 function experiment(enabled){
  $('letterLearnSettings').click();
  const toggle=$('letterExploreToggle');
  check(toggle&&toggle.checked!==enabled,'experiment starts in expected state');
  toggle.click();$('letterLearnClose').click();
  check(letterFormFields.experimentEnabled()===enabled,'experiment toggled');
 }
 experiment(true);
 for(const split of [false,true]){
  load();
  const seed='维保人员计划更换',opener=split?$('nativeBodySide'):button;
  const right=split?'\n下一段原文保留。':'';
  field.value=seed+right;field.setSelectionRange(seed.length,seed.length);
  field.dispatchEvent(new Event('input',{bubbles:true}));
  const base=revision,mark=changes.length;
  function intact(n,left){
   const text=left+right,rows=[...paper.querySelectorAll('[data-offset]')];
   return revision===base+n&&changes.length===mark+n&&field.value===text&&
    same(getDraft(),text)&&saved(text)&&rows.length===(split?2:1)&&
    rows.every(row=>row.getBoundingClientRect().height>0)&&rows.map(row=>row.textContent).join('\n')===text;
  }
  await wait(()=>intact(0,seed),'establish choice draft');
  opener.click();await wait(()=>opener.disabled,'choices body opened');
  await wait(()=>native('choices-ready'),'choices editor ready');
  async function verifyChoices(n,end,view){
   await wait(async()=>{
    const status=await native('sync');
    check(!status.blocked,'multi-choice blocked editing');
    return status.settled&&status.n===n&&intact(n,seed+end)&&(!view||await native(view));
   },'choices field, preview and local draft '+n+' '+(view||''));
  }
  await run('choices-commit');await verifyChoices(1,'冷','choices-visible');
  if(split){
   await run('choices-arrow-before-break');await verifyChoices(1,'冷','choices-expanded');
  }
  await run('choices-dismiss');await verifyChoices(1,'冷');
  await run('choices-erase');await verifyChoices(2,'');
  await run('choices-commit');await verifyChoices(3,'冷','choices-visible');
  await run('choices-expand');await verifyChoices(3,'冷','choices-expanded');
  await run('choices-accept');await verifyChoices(4,'冷冻水');
  await run('choices-undo');await verifyChoices(5,'冷');
  await run('done');await wait(()=>native('closed'),'choices editor closed');
  check(intact(5,seed+'冷')&&!opener.disabled,'choices close kept draft');
  report.phases.push(split?'split choices: Escape, badge, click second, undo':'sheet choices: unselected Tab, arrows, Tab second, undo');
 }
 experiment(false);
 // A sheet must refuse to overwrite an independently changed document.
 load();await open();
 field.value='已切换的合成稿';field.dispatchEvent(new Event('input',{bubbles:true}));
 const before=revision;
 await run('stale');
 await wait(()=>native('blocked'),'stale barrier');
 check(field.value==='已切换的合成稿'&&getDraft().body===field.value&&revision===before,'stale write');
 await run('discard');await wait(()=>native('closed'),'safe release');
 check(!button.disabled&&field.value==='已切换的合成稿'&&revision===before,'stale release');
 observer.disconnect();
 // Drive the second, independent body through the same real TextKit sheet.
 // The first draft and its selection must not inherit an announcement edit.
 phase='announcement';
 check(projectUI.choose('公告')&&projectUI.active,'open announcement');
 const doc=$('docBody'),docButton=$('nativeDocBodyOpen');
 check(docButton&&docButton.getClientRects().length&&doc.getClientRects().length,'visible announcement entry');
 const change=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))};
 change($('topicName'),'合成复验');change(doc,original);
 const model=projectUI.get(),stamp=projectUI.stamp;
 const docSaved=()=>JSON.parse(localStorage.getItem('bfwy.project.document.1.公告')||'null');
 const visible=text=>paper.textContent.replace(/\s/g,'').includes(text);
 await wait(()=>visible(original)&&docSaved()?.body===original,'initial announcement');
 doc.focus();doc.setSelectionRange(3,5);
 await run('menu');await wait(()=>docButton.disabled,'announcement lock');
 await pause(450);await run('ready');
 await run('narrow');await run('find');
 check(doc.value===original&&projectUI.stamp===stamp&&docSaved().body===original,'find changed the announcement');
 await run('mark');await run('find-marked');await run('cancel');await run('mark');
 check(doc.value===original&&projectUI.stamp===stamp&&docSaved().body===original,'announcement preedit');
 await run('commit');
 async function verifyDoc(text,seq){
  await wait(async()=>{
   const s=await native('sync');
   check(!s.blocked,'announcement sync interrupted');
   return s.n===seq&&s.settled&&visible(text)&&docSaved()?.body===text;
  },'announcement revision '+seq);
  check(projectUI.stamp===stamp+seq&&doc.value===text&&
        JSON.stringify(projectUI.get())===JSON.stringify({...model,body:text}),'independent announcement revision');
  check(getDraft().body==='已切换的合成稿'&&field.value==='已切换的合成稿'&&revision===before,'letter changed');
 }
 await verifyDoc(next,1);await run('undo');await verifyDoc(original,2);
 await run('redo');await verifyDoc(next,3);
 await run('done');await wait(()=>native('closed'),'close announcement');
 check(!docButton.disabled&&document.activeElement===doc&&doc.selectionStart===4&&doc.selectionEnd===4,'announcement caret');
 report.phases.push('announcement saved, restored selection, letter intact');
 await run('side-size');
 await wait(()=>innerWidth===840,'narrow desktop');
 change(doc,original);doc.focus();doc.setSelectionRange(3,5);
 const closeDoc=await openSide(true),prior=projectUI.stamp;
 await run('mark');await run('cancel');await run('mark');await run('commit');
 await wait(async()=>{const s=await native('sync');return s.n===1&&s.settled&&!s.blocked&&visible(next)&&
    docSaved()?.body===next&&doc.value===next&&projectUI.stamp===prior+1},'side announcement');
 await run('undo');
 await wait(async()=>{const s=await native('sync');return s.n===2&&s.settled&&visible(original)&&
    docSaved()?.body===original&&doc.value===original&&projectUI.stamp===prior+2},'side announcement undo');
 await closeDoc();
 check(getDraft().body==='已切换的合成稿'&&revision===before,'side announcement touched letter');
 report.phases.push('side announcement synced, undone and isolated');
 // Use a real center and AppKit menu items. The final targets only count
 // invocations so this fixture cannot open a file picker or start a service.
 phase='review center';
 doc.focus();doc.setSelectionRange(3,5);
 const reviewStamp=projectUI.stamp;
 const openReview=async()=>{
  await run('review-open');
  await wait(()=>native('review-visible'),'review panel');
  await pause(300);
 };
 const returned=async()=>{
  await wait(()=>native('review-closed'),'review end');
  check(doc.value===original&&projectUI.stamp===reviewStamp&&doc.selectionStart===3&&doc.selectionEnd===5,
        'review changed synthetic selection or draft');
 };
 await openReview();
 await run('review-layout');await run('review-snapshot');
 await run('review-cancel');await returned();
 await run('review-no-action');
 // A menu item that lost its old action must not run a replacement.
 await openReview();await run('review-stale');await returned();
 await wait(()=>native('review-settled'),'stale review response');
 await run('review-no-action');
 await openReview();await run('review-disabled');await returned();
 await wait(()=>native('review-settled'),'disabled menu command');
 await run('review-no-action');
 // Removing a range must not turn an AI selection request into a
 // whole-field request. The synthetic target only counts invocations.
 doc.focus();doc.setSelectionRange(3,5);
 await openReview();
 doc.setSelectionRange(5,5);
 await run('review-cleared');
 await wait(()=>native('review-closed'),'selection changed');
 await wait(()=>native('review-settled'),'stale selection response');
 await run('review-no-action');
 doc.focus();doc.setSelectionRange(3,5);
 await openReview();await run('review-invalidated');await returned();
 await wait(()=>native('review-settled'),'dismissed session');
 await run('review-no-action');
 await openReview();await run('review-pdf');await returned();
 await wait(()=>native('review-once'),'single explicit review action');
 await run('review-restored');
 const blocking=document.createElement('dialog');
 document.body.append(blocking);blocking.showModal();
 await run('review-modal');
 await wait(()=>native('review-settled'),'review web modal');
 check(blocking.open&&await native('review-closed')&&await native('review-once'),'review over web modal');
 blocking.close();blocking.remove();
 report.phases.push('review sheet cancel, selection, stale action, single routing and modal guards');
 // Force the production page-loss hook without navigating this test driver.
 // Do not detach a session with the same numeric id from a replacement page.
 change(doc,original);
 doc.focus();doc.setSelectionRange(3,5);
 docButton.click();await wait(()=>docButton.disabled,'second announcement lock');
 await pause(450);await run('ready');
 const lastStamp=projectUI.stamp;
 await run('navigation');await run('discard');
 await wait(()=>native('closed'),'close disconnected sheet');
 check(doc.value===original&&lastStamp===projectUI.stamp&&docButton.disabled,'old session touched a replacement page');
 report.phases.push('disconnected sheet retained for copy, no detach to next page');
 report.passed=true;
}catch(e){
 report.failure=String(e?.message||e).slice(0,156);report.phase=phase;
}
return JSON.stringify(report);
