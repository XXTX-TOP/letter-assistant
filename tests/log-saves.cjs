// Exercise the original handlers with synthetic DOM and storage adapters.
// No actual save dialog, filesystem write, model, font scan or printer.
'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const code=id=>fs.readFileSync('src/'+id+'.js','utf8');
const noop=()=>{},yes=()=>true,marker='SYNTHETIC-NEVER-PRINT';
const err=()=>{throw Error(marker)},tick=()=>new Promise(r=>setImmediate(r));
function fixture(file,start,stop){
 const script=code(file),at=script.indexOf(start),end=stop?script.indexOf(stop,at):script.length;
 assert(at>=0&&end>at);
 const nodes=new Map(),node=()=>({dataset:{},children:[],scrollTop:0,scrollLeft:0,
  querySelectorAll:()=>[],classList:{contains:()=>false,add:noop,remove:noop}});
 const $=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 const ctx=vm.createContext({window:{addEventListener:noop,scrollTo:noop,print:noop},document:{addEventListener:noop,
  querySelector:node,body:node(),documentElement:node(),fonts:{ready:Promise.resolve()}},
  navigator:{},setTimeout:()=>1,clearTimeout:noop,performance,$,notify:noop,ready:yes,scrollX:0,scrollY:0,
  projectUI:{active:false,stamp:2},revision:1,songReady:Promise.resolve(),getDraft:()=>({body:marker})});
 vm.runInContext(code('diagnostics'),ctx);ctx.letterLog.configure(1);
 let last=ctx.letterLog.events().length;
 function check(name,result,stage,reason){
  const r=ctx.letterLog.report(),events=Array.from(r.events).slice(last);last=r.events.length;
  assert.deepEqual(events.map(e=>e.code),[name+'_BEGIN',result]);
  const [a,b]=events;
  assert(a.trace>0&&a.trace===b.trace);
  assert.equal(r.axes.source[b.values.source],stage);
  if(reason)assert.equal(r.axes.reason[b.values.reason],reason);
  assert(!JSON.stringify(r).includes(marker));
 }
 return {run:()=>vm.runInContext(script.slice(at,end),ctx),ctx,check,$};
}
async function drafts(other){
 const {ctx,run,check}=other?fixture('project-editor','let largeJob=null;','function canSwitch('):
  fixture('editor','let savedRevision=-1','function resumeLetter(');
 Object.assign(ctx,{storeTimer:0,saveTimer:0,unwritten:true,active:yes,api:{normalize:x=>x},get:ctx.getDraft,
  KEY:'key',kind:'fixture',stamp:1,draftKey:()=>'key',say:noop,draftShelf:{title:()=>marker},
  photoDrafts:{large:()=>false,saveText:noop}});
 run();
 const invoke=other?ctx.flush:ctx.remember;
 const next=()=>{ctx.unwritten=true;ctx.revision++;ctx.stamp++};
 invoke();check('SAVE','SAVE','写入');
 // Another timer on unchanged content must not create a second operation.
 invoke();next();
 ctx.photoDrafts.saveText=()=>{throw Object.assign(Error(marker),{name:'DraftConflict'})};
 invoke();check('SAVE','CONFLICT','写入');
 next();ctx.photoDrafts.saveText=err;
 invoke();check('SAVE','WRITE','写入');
 next();ctx.photoDrafts.large=yes;ctx.photoDrafts.save=async()=>true;
 invoke();await tick();check('SAVE','SAVE','写入');
 next();ctx.photoDrafts.save=async()=>err();
 invoke();await tick();check('SAVE','WRITE','写入');
 next();ctx.photoDrafts.save=async()=>true;
 invoke();next();await tick();check('SAVE','SAVE_CANCEL','写入');
}
async function fonts(){
 const {run,ctx,check}=fixture('guide','async function load(){','load().catch(');
 Object.assign(ctx,{nativeSong:false,missing:['宋体'],seen:true,fontKey:'key',dismissed:false,
  remember:noop,fontAvailability:{check:async()=>new Map(),reminder:()=>({})}});
 run();await ctx.load();check('FONT','FALLBACK','服务检测');
 ctx.nativeSong=true;await ctx.load();check('FONT','FONT','服务检测');
 ctx.fontAvailability.check=err;await assert.rejects(ctx.load());check('FONT','FONT_FAIL','服务检测');
 ctx.dismissed=true;await ctx.load();check('FONT','FONT_CANCEL','服务检测');
}
async function pdf(){
 const {ctx,run,check,$}=fixture('project-editor',"$('printPdf').onclick=async");
 let accepted=0,prepared=0,held=false,released=0;
 Object.assign(ctx,{filing:{printing:false,printChanged:false,
  beginPDF(){this.printing=true},finishPDF(){this.printing=false}},
  previewSync:{preparePrint(){prepared++}},
  letterFormFields:{beginPDF(){held=true},endPDF(){if(held)released++;held=false}},
  zoom:noop,personalFonts:{ready:yes},model:()=>({subject:marker}),render:noop,reviewLayout:()=>[],
  documentCheck:{inspect:yes},printPhotos:noop});
 const sheets=$('sheets'),rect={top:0,left:0,width:595,height:842};
 sheets.children=[{getBoundingClientRect:()=>rect}];
 run();
 const start=$('printPdf').onclick;
 await start();check('PRINT_PREP','PRINT_PREP_OK','等待原生响应','宿主未确认');
 assert.equal(prepared,1);assert.equal(released,1);assert.equal(held,false);
 ctx.personalFonts.ready=()=>false;
 await start();check('PRINT_PREP','PRINT_PREP_CANCEL','服务检测');
 assert.equal(prepared,2);assert.equal(released,1);assert.equal(held,false);
 ctx.personalFonts.ready=yes;sheets.querySelectorAll=()=>[{decode:err}];
 await start();check('PRINT_PREP','PRINT_PREP_FAIL','解码');
 assert.equal(prepared,3);assert.equal(released,2);assert.equal(held,false);
 assert.equal($('printPdf').disabled,false);
 sheets.querySelectorAll=()=>[];
 ctx.window.webkit={messageHandlers:{printDoc:{postMessage(){accepted++}}}};
 await start();assert.equal(accepted,1);check('PRINT_PREP','PRINT_PREP_OK','等待原生响应','仅完成请求');
 assert.equal(prepared,4);assert.equal(held,true);
 await start();assert.equal(accepted,1);assert.equal(prepared,4);
 assert.deepEqual(Array.from(await ctx.beginPDF(true)),[1,595,842]);
 ctx.filing.finishPDF();ctx.finishPDF(true);check('PDF','PDF','等待原生响应');
 assert.equal(held,false);assert.equal(released,3);
 // The sheet owns this request. It must reach the same preparation code
 // without asking the main window for a second, competing save panel.
 assert.equal(await start(null,true),marker);check('PRINT_PREP','PRINT_PREP_OK','等待原生响应','仅完成请求');
 assert.equal(accepted,1);assert.equal(ctx.filing.printing,true);assert.equal(held,true);
 assert.equal(await start(null,true),undefined);
 ctx.filing.finishPDF(false);ctx.letterFormFields.endPDF();
 assert.equal(held,false);
 rect.left=30;assert.equal(await ctx.beginPDF(true),0);
 ctx.finishPDF(false);check('PDF','PDF_FAIL','核对');
 sheets.querySelectorAll=()=>[{decode:err}];
 await assert.rejects(ctx.beginPDF(true));ctx.finishPDF(false);check('PDF','PDF_FAIL','解码');
}
(async()=>{
 await drafts(false);await drafts(true);await fonts();await pdf();
 console.log('PASS 23 synthetic results: text/photo drafts, conflict, stale save, fonts, print preparation and PDF callbacks');
})().catch(e=>{console.error(e);process.exitCode=1});
