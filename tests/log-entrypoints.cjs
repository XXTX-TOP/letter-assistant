// Small offline fixtures for the real desktop entry points. Do not feed
// journal objects any document text, user labels, errors or bridge payloads.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const crypto=require('node:crypto').webcrypto;
const marker='LA-PRIVATE-ONLY';
const hidden=()=>{throw Error(marker)};
const noop=()=>{},yes=()=>true,tick=()=>new Promise(r=>setImmediate(r));
const nodes=new Map();
function el(){
 return {value:'',options:[{},{}],isConnected:true,dataset:{},add(){},append(){},addEventListener(){},
  classList:{contains:k=>k==='macOffice',add(){},remove(){},toggle(){}},getClientRects:()=>[{}],
  before(){},replaceChildren(){},focus(){},setAttribute(){},querySelector:el,querySelectorAll:()=>[],closest:()=>null,
  selectionStart:0,selectionEnd:0,maxLength:1000,
  setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
  setRangeText(t,a,b){this.value=this.value.slice(0,a)+t+this.value.slice(b)},
  dispatchEvent(){ctx.revision++;return true}};
}
const $=k=>{if(!nodes.has(k))nodes.set(k,el());return nodes.get(k)};
const ctx=vm.createContext({navigator:{platform:'MacIntel'},performance,crypto,TextDecoder,Blob,Event,
 document:{createElement:el,documentElement:el(),body:el(),querySelector:()=>null,addEventListener:noop},$,
 window:{addEventListener:noop},Option:function(){},setTimeout:()=>1,clearTimeout:noop,
 notify:noop,addEventListener:noop,dispatchRules:{local:()=>marker},ready:yes,confirm:yes});
const run=s=>vm.runInContext(s,ctx);
const load=file=>vm.runInContext(fs.readFileSync('src/'+file+'.js','utf8'),ctx,{filename:file+'.js'});
load('diagnostics');
const log=ctx.letterLog;
let scenarios=0;
function verify(name,result,stage,reason,where,timed=true){
 const r=log.report(),stop=name+'_'+result;
 const events=Array.from(r.events).filter(e=>e.code.startsWith(name+'_'));
 const last=events.at(-1);
 assert.equal(last?.code,stop);
 assert(last.trace>0&&Number.isFinite(last.ms)&&last.ms>=0);
 assert.deepEqual(events.filter(e=>e.trace===last.trace).map(e=>e.code),[name+'_BEGIN',stop]);
 if(stage)assert.equal(r.axes.source[last.values.source],stage);
 if(reason)assert.equal(r.axes.reason[last.values.reason],reason);
 if(where)assert.equal(r.axes.surface[last.values.surface],where);
 assert(!JSON.stringify(r).includes(marker));
 assert(!r.proof.some(e=>!e.code.startsWith('CP_')));
 const timing=r.metrics.find(x=>x.name===stop);
 if(timed)assert.equal(timing.count,events.filter(e=>e.code===stop).length);
 else assert.equal(timing,undefined);
 scenarios++;
}
async function sqlite(){
 const F=require('../src/filing-sqlite.js');
 const record={id:'1'.repeat(32),title:marker};
 const rows=[record],nonce=()=>'01234567-89ab-cdef-0123-123456789abc';
 let corrupt=false,fail=false;
 const send=async msg=>{
  if(fail)hidden();
  if(msg.op==='clear')return {version:1};
  const fields={generation:msg.generation,version:1};
  return msg.op==='replace'?fields:{...fields,ids:[corrupt?marker:record.id]};
 };
 const prior=globalThis.letterLog;globalThis.letterLog=log;
 try{
  const engine=F.create({send,normalize:s=>s,nonce});
  assert.deepEqual((await engine.run(rows,marker)).ids,[record.id]);
  verify('LEDGER_SQL','OK','核对','已完成');
  corrupt=true;
  assert.equal((await engine.run(rows,marker)).source,'js');
  verify('LEDGER_SQL','FAIL','核对','沿用本机查询');
  fail=true;
  assert.equal((await engine.run(rows,marker)).source,'js');
  verify('LEDGER_SQL','FAIL','索引更新','沿用本机查询');
  assert.equal(await engine.run(rows,marker,()=>false),null);
  verify('LEDGER_SQL','CANCEL','准备','上下文已变');
 }finally{if(prior)globalThis.letterLog=prior;else delete globalThis.letterLog}
}
async function archive(){
 load('backup-ui');
 const pack=ctx.archivePack={pack:async()=>({file:{size:123},data:[],count:1})};
 const ui=run('backupUI');
 ui.open(el(),[marker]);ctx.confirm=()=>false;
 await $('packSave').onclick();
 verify('BACKUP_MAKE','CANCEL','核对','用户未确认');
 ctx.confirm=yes;ctx.download=()=>true;
 $('packPass').value=$('packAgain').value=marker;
 await $('packSave').onclick();
 assert.equal($('packPass').value,'');
 verify('BACKUP_MAKE','OK','保存请求');
 pack.pack=hidden;
 await $('packSave').onclick();
 verify('BACKUP_MAKE','FAIL','组合文件');
 const row={conflicts:[],added:1};
 let fails=false;
 pack.parse=async()=>({preview:row,restore:async()=>{
  if(fails)throw Object.assign(Error(marker),{name:'QuotaExceededError'});
  return row;
 }});
 const input=$('packFile'); input.files=[{name:marker}];
 for(fails of [false,true]){
  input.onchange();await tick();
  verify('BACKUP_CHECK','OK','显示结果');
  await $('packRestore').onclick();
  verify('BACKUP_LOAD',fails?'FAIL':'OK','提交更改',fails?'空间不足':'已完成');
  assert(!ui.busy);
 }
}
async function docx(){
 ctx.wordAudit={names:{},label:{},inspect:async()=>({
  evidence:{state:'review',counts:{},size:{total:1,groups:[]},structure:{}},
  notes:[marker],sections:[],fonts:[],themes:[]})};
 load('word-audit-view');
 const view=ctx.wordAuditView(el(),{save:noop});
 const file={name:marker+'.docx',size:100};
 await view.run(()=>file,marker);
 verify('DOCX_AUDIT','OK','显示结果');
 ctx.wordAudit.inspect=hidden;
 await view.run(()=>file,marker);
 verify('DOCX_AUDIT','FAIL','核对');
 const read=view.run(()=>file,marker);
 view.reset();await read;
 verify('DOCX_AUDIT','CANCEL','读取');
 Object.assign(ctx,{wordView:{make:el},wordArchive:{ensure:ok=>{if(!ok)hidden()}},
  prepareTemplateDialog:noop,makeWordFontUI:el,makeWordReplacement:el,makeWordPhoto:el,
  makeTemplateUI:()=>({filling:true,dirty:true}),makeWordChanges:()=>({}),wordSource:{open:hidden}});
 load('word-editor');
 await ctx.importFiles([file]);verify('WORD_OPEN','FAIL','读取');
 ctx.wordSource.open=async()=>({fields:[]});
 await ctx.importFiles([file]);verify('WORD_OPEN','FAIL','核对');
 ctx.confirm=()=>false;ctx.wordSource.open=async()=>({fields:[{value:marker}]});
 await ctx.importFiles([file]);verify('WORD_OPEN','CANCEL','核对');
 assert(!$('importWord').disabled);
}
async function nativeBody(){
 let last,open=true;
 Object.assign(ctx,{webkit:{messageHandlers:{nativeBody:{postMessage:async m=>{last=m;return open}},letterDesktop:{}}},
  projectUI:{active:false,stamp:0},dispatchHub:{},letterGuide:{},filing:{},photoDrafts:{checkWriter:noop},
  formatUI:{bodyStyled:()=>false},previewSync:{read:f=>f.value,composing:()=>false},
  activeSaves:0,revision:0,letterIdentity:1,schedulePreviewView:noop,innerWidth:1200});
 load('mac-native-body');
 const api=ctx.letterNativeBody;
 for(const side of [true,false]){
  const where=side?'分栏正文':'独立正文';
  const field=$('body');field.value='';field.setSelectionRange(0,0);
  open=false;assert(!await api.openCurrent(side));verify('MAC_BODY','FAIL','等待原生响应',null,where);
  open=true;assert(await api.openCurrent(side));verify('MAC_BODY','OK','等待原生响应',null,where);
  const d={key:'edit',id:last.id,baseRevision:0,revision:1,beforeLength:0,length:marker.length,
   location:0,removed:'',inserted:marker,start:marker.length,count:0};
  assert.equal(api.apply({...d,count:1}),false);assert.equal(field.value,'');
  verify('MAC_WRITE','FAIL','核对','输出不合规',where);
  assert(api.apply(d));assert.equal(field.value,marker);
  verify('MAC_WRITE','OK','写入','已完成',where);
  assert(api.finish(last.id,1,0,0));
 }
}
async function forms(){
 let click,last,allow=false;
 Object.assign(ctx,{pending:false,innerHeight:750,MutationObserver:class{observe(){}},requestAnimationFrame:()=>1});
 ctx.document.addEventListener=(type,cb)=>{if(type==='click')click=cb};
 ctx.document.querySelectorAll=()=>[];
 ctx.document.body.matches=ctx.document.documentElement.matches=()=>false;
 ctx.formatUI.fieldStyled=()=>false;
 ctx.webkit.messageHandlers.letterFormFields={postMessage:m=>{if(!allow)hidden();last=m}};
 const subject=$('subject');
 $('entry').contains=yes;
 Object.assign(subject,{id:'subject',form:$('entry'),type:'text',tagName:'INPUT',
  matches:q=>q.startsWith('textarea'),contains:yes,getBoundingClientRect:()=>({x:3,y:4,width:120,height:30})});
 ctx.document.elementFromPoint=()=>subject;
 load('mac-form-fields');
 const pick=()=>click({target:subject,button:0,isTrusted:true,detail:1});
 pick();verify('MAC_FORM','FAIL','等待原生响应');
 allow=true;pick();verify('MAC_FORM','OK','等待原生响应','仅完成请求');
 assert(ctx.letterFormFields.release(last.session));
 assert.equal(log.events().at(-1).code,'FORM_RELEASE');
 pick();
 const cancel={session:last.session,seq:1,action:'cancel',start:0,length:0,value:''};
 assert(!ctx.letterFormFields.apply({...cancel,value:marker}));
 verify('MAC_WRITE','FAIL','核对','输出不合规','原生表单');
 assert(ctx.letterFormFields.apply(cancel));
 verify('MAC_WRITE','CANCEL','写入','主动取消','原生表单');
 assert.equal(subject.value,'');
}
async function review(){
 ctx.workForms={resident:{itemKey:()=>false}};
 ctx.projectDocs={team:{is:()=>false},meetingNotice:{kind:'meeting'}};
 ctx.document.querySelector=q=>q==='#body'?$('body'):null;
 const draft={body:marker};
 $('body').value=marker;
 load('professional-review');load('preflight');
 const check=run('documentCheck');
 assert(check.inspect(draft,null));
 verify('DOC_RULES','OK','核对');
 verify('GOV_RULES','OK','核对');
 const source=fs.readFileSync('src/preflight.js','utf8');
 const failed=run('((professionalReview)=>{'+source+'\nreturn documentCheck})')({review:hidden});
 assert.throws(()=>failed.inspect(draft,null));
 verify('GOV_RULES','FAIL','核对');
 verify('DOC_RULES','FAIL','核对');
 ctx.projectDocs.team.is=hidden;
 assert.throws(()=>check.inspect(draft,null));
 verify('DOC_RULES','FAIL','核对');
}
async function presets(){
 load('template-preset-ui');
 ctx.templatePreset={format:'fixture',start:data=>data,kind:()=>marker};
 const data={format:'fixture',name:marker},file={size:10,text:async()=>JSON.stringify(data)};
 let failure=false,downloads=0;
 ctx.projectUI.active=false;ctx.getDraft=()=>({body:marker});
 ctx.templatePreset.create=draft=>({...data,draft});
 ctx.download=()=>downloads++;
 $('templateLibrary').close=noop;
 const lib=ctx.makePersonalPresets({store:async()=>{if(failure)hidden()},guard:yes});
 await $('presetStore').onclick();verify('PRESET_SAVE','OK','写入');
 failure=true;
 await $('presetStore').onclick();verify('PRESET_SAVE','FAIL','写入');
 await $('presetExport').onclick();verify('PRESET_SAVE','OK','保存请求','仅交付下载');
 assert.equal(downloads,1);
 ctx.projectUI.openDraft=yes;
 await lib.load(file);verify('PRESET_OPEN','OK','内容还原');
 ctx.projectUI.openDraft=()=>false;
 await lib.load(file);verify('PRESET_OPEN','CANCEL','内容还原');
 await lib.load({...file,text:hidden});verify('PRESET_OPEN','FAIL','读取');
}
async function extraViews(){
 // Only synthetic DOM controls. Exercise the actual entry points rather
 // than issuing matching operation names from the test.
 const fake=()=>({...el(),select(){},showModal(){this.open=true},close(){this.open=false;this.onclose?.()},
  remove(){this.isConnected=false},insertRow:fake,appendChild:noop});
 ctx.document.createElement=fake;ctx.document.createDocumentFragment=fake;
 const timers=new Map(),runNow=async()=>{for(const [id,v] of [...timers])if(v.ms===0&&timers.delete(id))await v.fn()};
 ctx.setTimeout=(fn,ms)=>{const id=Symbol();timers.set(id,{fn,ms});return id};
 ctx.clearTimeout=id=>timers.delete(id);
 ctx.wordFontReport={scan:async()=>({used:[{name:marker,roles:['body'],embeddedFaces:{},embedded:'full'}]})};
 ctx.fontAvailability={check:()=>new Map([[marker,'system']])};
 load('word-font-ui');
 const source={};const view=ctx.makeWordFontUI(()=>source);
 view.start();await runNow();verify('SOURCE_FONTS','OK','显示结果','已完成');
 view.start();view.clear();await runNow();verify('SOURCE_FONTS','CANCEL','解析');
 ctx.fontAvailability.check=hidden;view.start();await runNow();verify('SOURCE_FONTS','OK','显示结果','结果待核对');
 ctx.wordFontReport.scan=hidden;view.start();await runNow();verify('SOURCE_FONTS','FAIL','解析');
 ctx.formatUI={forget:noop};ctx.wordView={make:fake};ctx.wordArchive={ensure:ok=>{if(!ok)hidden()}};
 ctx.wordTemplate={suggest:()=>[],mark:()=>new Map(),has:()=>false};
 ctx.prepareTemplateDialog=noop;ctx.makeWordLibrary=()=>({});
 nodes.set('slotBox',fake());
 load('word-template-ui');
 const model={fields:[]};
 const edit=ctx.makeTemplateUI({current:()=>model,guard:yes,open:noop,save:noop,dirty:noop,refresh:noop,update:noop,fail:noop});
 edit.propose();verify('SLOTS_READ','FAIL','解析');
 ctx.wordTemplate.suggest=()=>[{a:0,b:1,old:'_',name:marker,t:{label:marker,p:{index:0}}}];
 edit.propose();verify('SLOTS_READ','OK','显示结果');
 $('slotCancel').onclick();verify('SLOTS_SET','CANCEL','核对','用户未确认',null,false);
 edit.propose();$('slotApply').onclick();verify('SLOTS_SET','OK','写入');
 ctx.wordTemplate.mark=hidden;edit.propose();$('slotApply').onclick();verify('SLOTS_SET','FAIL','写入');
 const draft={daily:{project:marker}};
 ctx.dailyLedger={headings:[marker],limit:4000000,parse:()=>({urgent:[]}),
  propose:()=>({summary:[],notes:[],next:draft})};
 ctx.dailyReport={workGrid:()=>({rows:[[]]})};ctx.projectDocs={normalize:x=>x};
 ctx.document.body.appendChild=frame=>{nodes.set(frame.id,frame)};
 ctx.$=id=>id==='ledgerDialog'?nodes.get(id):$(id);
 load('daily-ledger-ui');
 let result=false;
 ctx.openDailyLedger(()=>draft,()=>result);
 const scan=()=>{$('ledgerRaw').value=marker;$('ledgerCheck').onclick()};
 const apply=()=>{$('ledgerReady').checked=true;$('ledgerUse').onclick()};
 scan();verify('DAILY_SCAN','OK','显示结果');
 apply();verify('DAILY_APPLY','CANCEL','提交更改');
 draft.other=1;apply();verify('DAILY_APPLY','FAIL','核对');
 scan();result=true;apply();verify('DAILY_APPLY','OK','提交更改');
 nodes.delete('ledgerDialog');ctx.openDailyLedger(()=>draft,()=>false);
 ctx.dailyLedger.parse=hidden;scan();verify('DAILY_SCAN','FAIL','解析');
}
(async()=>{
 log.operation('WORD_OPEN',marker,marker).ok(marker);
 const bad=log.operation('WORD_OPEN',marker,'read');
 bad.at(marker);bad.fail(marker);bad.ok();bad.cancel();
 assert(!log.operation(marker));assert(!log.operation('__proto__'));
 assert(!log.report().events.some(e=>e.code==='WORD_OPEN_OK'));
 assert(log.report().events.some(e=>e.code==='WORD_OPEN_FAIL'&&!e.trace));
 assert(!JSON.stringify(log.report()).includes(marker));
 log.configure(1);
 const old=log.operation('WORD_OPEN');await log.clear();old.fail();
 assert(!log.report().events.length);
 log.configure(1);
 await sqlite();await archive();await docx();await nativeBody();await forms();await review();await presets();await extraViews();
 const summary=await log.history();
 assert(!JSON.stringify(summary).includes(marker));
 assert.equal(log.diagnosticSnapshot().length,0);
 console.log('PASS',scenarios,'entry point outcomes, no private payload, no duplicate terminals');
})().catch(e=>{console.error(e);process.exitCode=1});
