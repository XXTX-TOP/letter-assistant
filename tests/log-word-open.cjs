'use strict';
// Real editor entry points in an isolated synthetic DOM. Stubs for document
// bytes, rendering and downloads keep this a single-file contract check.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const noop=()=>{},ok=()=>true,canary='SYNTHETIC-UNRELEASED',bad=()=>{throw Error(canary)};
const nodes=new Map();
function el(){
 return {value:'',children:[],dataset:{},options:[{},{}],classList:{add:noop,toggle:noop,remove:noop},
  replaceChildren:noop,append:noop,appendChild:noop,querySelector:el,addEventListener:noop,setAttribute:noop,focus:noop};
}
const $=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
let overlay='';
const ctx=vm.createContext({performance,navigator:{platform:'Linux'},crypto:require('node:crypto').webcrypto,
 document:{addEventListener:noop,querySelector:selector=>selector.includes('[open]')?
  (overlay&&selector.includes('#'+overlay+'[open]')?el():null):el(),body:el()},window:{addEventListener:noop},$,Option:function(){},
 clearTimeout:noop,setTimeout:(fn,ms)=>{if(ms===0)queueMicrotask(fn);return 1},TextDecoder,
 makeWordFontUI:()=>({clear:noop,start:noop}),makeWordReplacement:()=>({clear:noop}),
 makeWordPhoto:()=>({clear:noop,start:noop}),makeWordChanges:()=>({close:noop}),
 makeTemplateUI:()=>({changed:noop,loaded:noop,reset:noop,beforeSave:noop,fileTitle:()=>"copy",filling:true,dirty:false}),
 wordView:{make:el,preview:noop},wordArchive:{ensure:flag=>{if(!flag)bad()}},
 wordReview:{compatible:()=>false,inspect:()=>({format:[],punct:[],notes:[],consistency:[]})},
 wordLetter:{release:noop,parseText:()=>({format:'demo'})},
 wordSource:{open:async f=>{
  if(f.broken)bad();
  return {fields:f.locked?[]:[{base:canary,value:canary,p:{}}],file:f,media:[],tables:[],paras:[],box:{w:1,h:1,t:0,b:0,l:0,r:0}};
 },save:()=>new Blob(['synthetic'])},
 prepareTemplateDialog:noop,notify:noop,ready:ok,canReplace:ok,confirm:ok,scale:0,revision:0,
 filing:{prepare:noop,saved:noop,reset:noop,nativeSave:false},layout:{units:{mm:x=>x}},
 formatUI:{forget:noop},personalFonts:{close:noop},workspace:{leave:noop},previewSync:{reset:noop},
 rectification:{kind:'test-a'},projectRequest:{kind:'test-b'},download:noop,projectDocs:{format:'demo'},
 projectUI:{openDraft:ok},render:noop,remember:noop,restore:noop});
const read=name=>fs.readFileSync('src/'+name+'.js','utf8');
vm.runInContext(read('diagnostics'),ctx);
vm.runInContext(read('word-editor'),ctx);
const log=ctx.letterLog,open=files=>ctx.importFiles(files);
function expect(name,state,phase,reason){
 const rows=log.report().events.filter(r=>r.code.startsWith(name+'_'));
 const last=rows.at(-1);
 assert.equal(last?.code,name+'_'+state);
 assert(last.trace>0);
 assert.equal(rows.filter(r=>r.trace===last.trace).length,2);
 assert.equal(log.axes.source[last.values.source],phase);
 if(reason)assert.equal(log.axes.reason[last.values.reason],reason);
}
(async()=>{
 log.configure(1);
 const file={name:canary+'.docx'},locked={...file,locked:true},broken={...file,broken:true};
 const text={name:canary+'.md',size:10,arrayBuffer:()=>new TextEncoder().encode(canary).buffer};
 for(overlay of ['laLocaleDialog','laRegionalDialog']){
  const before=log.report().events.length;
  let read=false;
  await open([{...text,arrayBuffer(){read=true;return text.arrayBuffer()}}]);
  assert.equal(read,false);
  assert.equal(log.report().events.length,before);
 }
 overlay='';
 ctx.projectUI.openDraft=()=>false;
 await open([text]);expect('TEXT_OPEN','CANCEL','显示结果');
 ctx.projectUI.openDraft=ok;
 await open([text]);expect('TEXT_OPEN','OK','显示结果');
 await open([{...text,arrayBuffer:bad}]);expect('TEXT_OPEN','FAIL','读取');
 await open([broken]);expect('WORD_OPEN','FAIL','读取');
 await open([locked]);expect('WORD_OPEN','FAIL','核对');
 await open([broken,file]);expect('WORD_OPEN','OK','显示结果','部分完成');
 expect('WORD_REVIEW','OK','核对');
 await $('batchCheck').onclick();expect('WORD_BATCH','FAIL','读取','部分完成');
 await open([file]);expect('WORD_OPEN','OK','显示结果','已完成');
 await $('batchCheck').onclick();expect('WORD_BATCH','OK','核对');
 await $('saveWord').onclick();expect('WORD_COPY','OK','保存请求','仅交付下载');
 ctx.wordSource.save=bad;
 await $('saveWord').onclick();expect('WORD_COPY','FAIL','生成副本');
 ctx.wordReview.inspect=bad;await open([file]);expect('WORD_REVIEW','FAIL','核对');
 assert(!JSON.stringify([log.report(),await log.history()]).includes(canary));
 console.log('PASS Word open, no editable field, partial queue, review, batch result, dispatch, save failure and text cancellation');
})().catch(error=>{console.error(error);process.exitCode=1});
