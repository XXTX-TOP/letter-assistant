// Run via PreviewProbe with LETTER_WINDOW_PROOF on a disposable hosted Mac.
// No system keyboard, no synthetic DOM input and no focus repair after setup.
const report = {passed:false, visibleWebView:false, systemIME:null, physicalDisplay:null,
 input:'AppKit NSTextInputClient', capture:'WKWebView.takeSnapshot', frames:[], failures:[]};
let phase = 'setup';
const check = (ok, name) => { if (!ok) throw Error(name); };
const record = (ok, name) => { if (!ok) report.failures.push(phase + ' ' + name); };
const tick = () => new Promise(resolve => requestAnimationFrame(resolve));
async function wait(test, name) {
 const limit = performance.now()+3500;
 while (!test()) { check(performance.now()<limit,name); await tick(); }
}
try {
 const send = window.webkit?.messageHandlers?.fixtureInput;
 const gui = window.webkit?.messageHandlers?.fixtureWindow;
 check(hosted && send && gui && document.documentElement.classList.contains('macOffice'),'host');
 await songReady;
 await document.fonts.ready;
 const body = $('body'), paper = $('sheets'), original = '合成联验请安全回', final = original+'家';
 restore({subject:'合成窗口核对',to:'模拟收文组',body:original,org:'虚构单位',branch:'测试组',
          date:'2026-01-02',closing:'特此函告。',seq:'1',embed:false,blocks:[]});
 const identity = letterIdentity, initial = getDraft();
 const same = text => JSON.stringify(getDraft())===JSON.stringify({...initial,body:text});
 const saved = () => JSON.parse(localStorage.getItem(KEY)||'null');
 const stored = text => JSON.stringify(saved())===JSON.stringify({...initial,body:text});
 const rows = () => [...paper.querySelectorAll('[data-offset]')];
 const painted = text => {
  const lines = rows();
  return lines.length===1 && lines[0].dataset.offset==='0' && lines[0].textContent===text;
 };
 remember(); // establish the synthetic baseline once, then observe normal autosave
 check(identity && stored(original) && painted(original),'initial draft');
 await tick(); await tick();
 body.scrollIntoView({block:'center',behavior:'instant'});
 body.focus({preventScroll:true});
 body.setSelectionRange(original.length,original.length);
 const w = innerWidth, h = innerHeight;
 let starts = 0, ends = 0, endedAt, leaked = false, blur = false;
 body.addEventListener('blur',()=>{ blur=true; });
 body.addEventListener('compositionstart',e=>{ if (e.isTrusted) starts++; });
 body.addEventListener('compositionend',e=>{ if (e.isTrusted) { ends++; endedAt=performance.now(); } });
 // Observe independently of the native readback. No document strings, no
 // dispatch, no timer cancellation, no extra focus, render or save calls.
 const start=performance.now(), trace=report.trace=[];
 const kind=value=>value===original?'initial':value===original+'jia'?'preedit':value===final?'final':'other';
 function sample(event, e) {
  if (trace.length>=48) return;
  trace.push({event,ms:Math.round(performance.now()-start),starts,ends,
   trusted:e?.isTrusted,composing:e?.isComposing,inputType:e?.inputType,
   field:kind(body.value),paper:kind(rows().map(row=>row.textContent).join('')),
   stored:kind(saved()?.body),revision,savedRevision});
 }
 for (const name of ['compositionstart','compositionupdate','beforeinput','input','compositionend','blur'])
  body.addEventListener(name,e=>sample(name,e));
 const status=new MutationObserver(()=>sample('draftStatus'));
 status.observe($('state'),{subtree:true,childList:true,characterData:true});
 const watcher = new MutationObserver(()=>{
  if (starts && !ends && !painted(original)) {
   if (!leaked) sample('previewChangedBeforeEnd');
   leaked=true;
  }
 });
 watcher.observe(paper,{subtree:true,childList:true,characterData:true});
 function box(el, x, y, width, height) {
  const hit=pos=>el.contains(document.elementFromPoint(pos,y+height/2));
  check(x>=0 && y>=0 && x+width<=innerWidth && y+height<=innerHeight &&
        width>=4 && height>=4 && hit(x+1) && hit(x+width-1),'covered or clipped text');
  return [x,y,width,height];
 }
 async function capture(action, text, marked=false) {
  phase=action;
  await tick(); await tick();
  check(document.activeElement===body && !blur && body===$('body') && paper===$('sheets') &&
        identity===letterIdentity && !projectUI.active,'focus or draft replaced');
  if (!marked) {
   check(body.selectionStart===text.length && body.selectionEnd===text.length,'caret');
   check(same(text) && painted(text),'draft or preview mismatch');
  }
  const area=body.getBoundingClientRect(), style=getComputedStyle(body);
  const left=area.left+body.clientLeft+parseFloat(style.paddingLeft);
  const top=area.top+body.clientTop+parseFloat(style.paddingTop);
  const row=rows()[0], range=document.createRange();
  range.selectNodeContents(row);
  const r=range.getBoundingClientRect();
  check(r.left>area.right && body.scrollTop===0 && body.scrollLeft===0,'split layout');
  const boxes=[box(body,left,top,Math.min(180,area.right-left-12),parseFloat(style.lineHeight)),
               box(row,r.x,r.y,r.width,r.height)];
  if (text===final) {
   const last=row.lastChild;
   check(last?.nodeType===Node.TEXT_NODE && last.data.endsWith('家'),'last glyph');
   range.setStart(last,last.length-1);
   range.setEnd(last,last.length);
   const glyph=range.getBoundingClientRect();
   boxes.push(box(row,glyph.x,glyph.y,glyph.width,glyph.height));
  }
  const frame=await gui.postMessage({action,boxes});
  check(frame.width===innerWidth && frame.height===innerHeight && innerHeight===h,'window viewport');
  report.frames.push({...frame,boxes,caret:[body.selectionStart,body.selectionEnd]});
  record(frame.visible,'unreliable image');
  record(frame.marked===marked,'AppKit marked state');
 }
 async function resize(stage) {
  phase=stage;
  const target=await gui.postMessage({action:'resize'});
  check(stage==='narrow' ? target<w && target<=930 : target===w,'resize target');
  await wait(()=>innerWidth===target && innerHeight===h,'resize stalled');
 }
 await capture('normal',original);
 await resize('narrow');
 await capture('narrow',original);
 phase='marked';
 sample('sendMark');
 send.postMessage('mark');
 await wait(()=>starts===1 && body.value===original+'jia','missing preedit');
 // Cross both the 64 ms render fallback and the 350 ms draft timer.
 await new Promise(resolve=>setTimeout(resolve,550));
 sample('beforeMarkedSnapshot');
 await capture('marked',original,true);
 sample('afterMarkedSnapshot');
 check(!ends && body.value===original+'jia','early commit');
 report.preedit={previewUnchanged:!leaked && painted(original),draftUnchanged:stored(original)};
 record(report.preedit.previewUnchanged,'preedit entered preview');
 record(report.preedit.draftUnchanged,'preedit entered stored draft');
 phase='committed';
 sample('sendCommit');
 send.postMessage('commit');
 await wait(()=>ends===1 && body.value===final && painted(final),'last character not rendered');
 report.confirmToObservedPreviewMs=performance.now()-endedAt;
 await capture('committed',final);
 await wait(()=>stored(final),'last character not saved');
 await resize('restored');
 await capture('restored',final);
 status.disconnect(); watcher.disconnect();
 sample('finished');
 check(starts===1 && ends===1 && stored(final) && identity===letterIdentity && same(final) &&
       painted(final) && !blur && body.selectionStart===final.length && body.selectionEnd===final.length,
       'final state changed');
 report.composition={starts,ends};
 report.visibleWebView=report.frames.length===5 && report.frames.every(f=>f.visible);
 report.passed=report.visibleWebView && !report.failures.length;
} catch (error) {
 report.failures.push(phase+' '+String(error.message||error).slice(0,120));
}
return JSON.stringify(report);
