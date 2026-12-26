// Apple Silicon, an actual TextKit sheet and WebKit editor on a disposable hosted VM.
// No keyboard injection. The NSResponder calls below model an input client.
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
 await run('mark');await pause(430);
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
 report.passed=true;
}catch(e){
 report.failure=String(e?.message||e).slice(0,156);report.phase=phase;
}
return JSON.stringify(report);
