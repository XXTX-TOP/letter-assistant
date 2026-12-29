// Real click/change handlers in a disposable VM, no files, model or real DOM.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const read=f=>fs.readFileSync('src/'+f+'.js','utf8');
const sensitive='CANARY-SYNTHETIC-REVIEW',noop=()=>{},yes=()=>true,bad=()=>{throw Error(sensitive)};
function fragment(start,end,key='register-ui'){
 const source=read(key),a=source.indexOf(start),b=source.indexOf(end,a+start.length);
 assert(a>=0&&b>a,start);return source.slice(a,b);
}
let input,time=0,checked=0;
const controls=new Map();
function el(tag){
 const item={dataset:{},disabled:false,isConnected:true,setAttribute:noop,replaceChildren:noop,
  append:noop,click:noop};
 if(tag==='input')input=item;
 return item;
}
const $=key=>{if(!controls.has(key))controls.set(key,el());return controls.get(key)};
const r={kind:'工作联系函',title:sensitive,sha:sensitive,id:sensitive,draft:sensitive,family:1};
const ctx=vm.createContext({navigator:{},performance:{now:()=>++time},setTimeout:()=>1,clearTimeout:noop,
 window:{addEventListener:noop},document:{addEventListener:noop},Blob,el,$,r,detail:el(),pane:el(),
 api:{},seq:1,block:el,button:el,hint:el,pairs:el,archive:{},rows:[r],viewing:r,
 result:el(),pick:el(),warning:el,describe:()=>sensitive,pair:()=>[r,r],confirm:yes,discard:yes,
 control:(name,fn,css,key)=>{if(key)$(key).onclick=fn;return el()},tools:el(),message:noop,fail:noop,
 filtered:[r],section:'all',advancedPending:false,advancedResult:null,metadataDirty:false,syncScope:yes,
 viewDay:'',R:{csv:()=>sensitive},syncActions:noop,archivePack:{fileName:()=>sensitive},semanticHistory:{}});
const run=script=>vm.runInContext(script,ctx);
run(read('diagnostics'));ctx.letterLog.configure(1);
let cursor=ctx.letterLog.events().length;
function result(name,status,stage,reason){
 const report=ctx.letterLog.report(),events=Array.from(report.events).slice(cursor);cursor=report.events.length;
 assert.deepEqual(events.map(e=>e.code),[name+'_BEGIN',name+'_'+status]);
 const [a,b]=events;
 assert(a.trace&&a.trace===b.trace&&b.ms>=0&&b.ms<1000);
 assert.equal(report.axes.source[b.values.source],stage);
 if(reason)assert.equal(report.axes.reason[b.values.reason],reason);
 assert(!JSON.stringify(report).includes(sensitive));checked++;
}
async function docx(){
 run(fragment('function difference(result){','let seq=0,url=null;','word-audit-view'));
 ctx.difference({});
 const file=input;
 file.files=[{name:sensitive}];
 const partial={warnings:[sensitive],rows:[],changes:0,before:{},after:{}};
 ctx.api.compareOriginal=async()=>partial;
 await file.onchange();result('DOCX_DIFF','OK','显示结果','部分完成');
 ctx.api.compareOriginal=bad;
 await file.onchange();result('DOCX_DIFF','FAIL','比较');
 ctx.api.compareOriginal=async()=>{ctx.seq++;return partial};
 await file.onchange();result('DOCX_DIFF','CANCEL','比较','上下文已变');
}
async function versions(){
 run(fragment("const run=control('查看差异'","   box.append(el('p','','当前选中"));
 const compare=$('archiveCompareRun').onclick;
 ctx.archive.compareVersions=async()=>({missing:true,groups:{},changes:[],count:0});
 await compare();result('VERSION_DIFF','OK','显示结果','部分完成');
 ctx.archive.compareVersions=bad;
 await compare();result('VERSION_DIFF','FAIL','比较');
 ctx.confirm=()=>false;ctx.pair=()=>[r,{family:2}];
 await compare();result('VERSION_DIFF','CANCEL','核对','用户未确认');
 ctx.confirm=yes;ctx.archive.compareVersions=async()=>{ctx.viewing=null};
 await compare();result('VERSION_DIFF','CANCEL','比较','上下文已变');
 ctx.viewing=r;
}
async function related(){
 run(fragment("$('archiveSemantic').onclick=", "$('archiveReload').onclick="));
 $('archiveSemantic').onclick();const file=input;
 file.files=[{text:async()=>'{}'}];ctx.semanticHistory.matches=()=>[{row:r,score:.5}];
 await file.onchange();result('RELATED_READ','OK','显示结果');
 ctx.pane.hidden=true;await file.onchange();result('RELATED_READ','CANCEL','核对');
 ctx.pane.hidden=false;file.files=[{text:async()=>sensitive}];
 await file.onchange();result('RELATED_READ','FAIL','核对');
 run(fragment("if(r.sha)tools.append(control('取回成品'", "if(r.draft)tools.append(control('恢复编辑'"));
 ctx.viewing=r; // select the matching archive entry again before asking for a source
 const source=$('archiveSemanticSource').onclick,copy=$('archiveOriginal').onclick;
 let reads=0;
 ctx.archive.original=async()=>{reads++;return r};
 ctx.confirm=()=>false;await source();assert.equal(reads,0);
 result('RELATED_SOURCE','CANCEL','授权','用户未确认');
 ctx.confirm=yes;ctx.archive.checked=async()=>new Blob(['{}']);
 ctx.semanticHistory.source=()=>({body:sensitive});
 ctx.download=async()=>{time+=5000;return true};
 await source();result('RELATED_SOURCE','OK','保存请求','仅完成请求');
 await copy();result('ORIGINAL_COPY','OK','保存请求','仅完成请求');
 ctx.download=async()=>{time+=5000;return false};
 await source();result('RELATED_SOURCE','CANCEL','保存请求','宿主未确认');
 ctx.archive.checked=bad;
 await assert.rejects(source());result('RELATED_SOURCE','FAIL','读取');
 await assert.rejects(copy());result('ORIGINAL_COPY','FAIL','核对');
}
async function ledger(){
 run(fragment("$('archiveExport').onclick=","for(const btn of pane.querySelectorAll('[data-scope]'))"));
 const save=$('archiveExport').onclick;
 ctx.download=async()=>{time+=5000;return true};
 await save();result('LEDGER_EXPORT','OK','保存请求','仅完成请求');
 ctx.download=async()=>{time+=5000;return false};
 await save();result('LEDGER_EXPORT','CANCEL','保存请求','宿主未确认');
 ctx.R.csv=bad;await assert.rejects(save());result('LEDGER_EXPORT','FAIL','组合文件');
 ctx.R.csv=()=>sensitive;ctx.advancedResult={};
 ctx.archive.summary=async()=>{ctx.pane.hidden=true;return []};
 await save();result('LEDGER_EXPORT','CANCEL','核对','上下文已变');
 assert.equal(ctx.exporting,false);
}
(async()=>{
 await docx();await versions();await related();await ledger();
 console.log('PASS',checked,'comparison, retrieval, semantic material and ledger outcomes, no file or model access');
})().catch(e=>{console.error(e);process.exitCode=1});
