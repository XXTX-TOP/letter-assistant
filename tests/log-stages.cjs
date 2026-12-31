'use strict';
// Isolated production function bodies. The outer UI and all I/O are simulated.
// Fail if the source boundaries change. Never replace or invoke an OS host.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync('src/'+f+'.js','utf8');
const noop=()=>{},yes=()=>true,marker='FAKE-METADATA-ONLY',bad=()=>{throw Error(marker)};
const pane={},entry={id:marker},doc={format:'synthetic'};
const ctx=vm.createContext({
 navigator:{platform:'Linux'},performance,crypto:require('node:crypto').webcrypto,clearTimeout:noop,setTimeout:()=>1,
 document:{fonts:{ready:Promise.resolve()},addEventListener:noop,body:{classList:{contains:()=>false,add:noop,remove:noop}}},
 window:{addEventListener:noop},$:()=>({querySelectorAll:()=>[{}]}),notify:noop,open:yes,ready:yes,readyForProof:yes,
 check:noop,watch:noop,badge:noop,release:noop,close:noop,status:noop,draft:noop,bridge:noop,
 stamp:()=>1,paint:noop,finishStartup:noop,paintCount:noop,collapse:noop,clear:noop,progress:noop,lock:noop,
 busy:false,pass:0,job:null,retained:false,songReady:Promise.resolve(),personalFonts:{ready:yes},
 projectUI:{active:true,check:()=>({}),openDraft:yes,stamp:2},projectDocs:{format:'synthetic'},
 cancelled:'synthetic-cancel',invalidated:'synthetic-stale',
 proofSnapshot:()=>({pages:[{}]}),docx:()=>new Blob([marker]),
 layoutCheck:{compare:()=>({warnings:[]})},nativeResult:async()=>({report:{}}),readFile:async()=>({}),
 revision:1,note:noop,panel:{},pane,requestToken:0,editing:false,recovery:noop,installRows:noop,render:noop,fail:noop,
 viewing:entry,metadataEnabled:false,cancelAdvanced:noop,
 archive:{flush:noop,summary:()=>[entry],draft:()=>doc,original:()=>entry,resume:noop},
 session:{connected:true,cloud:false},running:false,connecting:false,drop:false,queued:0,latest:new Map(),
 dirty:new Set(),scan:false,uploaded:new Set(),retries:0,remote:new Set(),retryWrites:new Set(),conflicts:[],
 incoming:new Map(),A:{flush:noop},remember:noop,reconcile:()=>[],changes:new Map(),schedule:noop,
 pull:()=>1,invalidate:noop,disconnect:noop,photoDrafts:{read:bad}
});
vm.runInContext(read('diagnostics'),ctx);
function fixture(file,begin,end){
 const src=read(file),a=src.indexOf(begin),b=src.indexOf(end,a+begin.length);
 assert(a>=0&&b>a&&src.indexOf(begin,a+1)<0,file);
 vm.runInContext(src.slice(a,b),ctx,{filename:file+'.js'});
}
fixture('layout-proof-ui',' async function run(engine,',' async function save(output)');
fixture('draft-shelf',' async function openRecord(r)',' let request=0');
fixture('register-ui',' async function refresh(){',' // Refresh the date');
fixture('register-ui',' async function restoreDraft(r)',' function comparePanel(');
fixture('mac-vault',' async function sync(manual=false)',' async function disconnect()');
const log=ctx.letterLog;log.configure(1);
let n=0;
function check(name,state,stage,reason){
 const report=log.report(),last=report.events.at(-1);
 assert(last.trace);
 assert.deepEqual(Array.from(report.events).filter(e=>e.trace===last.trace).map(e=>e.code),[name+'_BEGIN',name+'_'+state]);
 assert.equal(report.axes.source[last.values.source],stage);
 if(reason)assert.equal(report.axes.reason[last.values.reason],reason);
 assert(!JSON.stringify(report).includes(marker));
 n++;
}
(async()=>{
 await ctx.run('word');check('PROOF_WORD','OK','显示结果');
 ctx.nativeResult=()=>({pageCount:2});await ctx.run('wordCount');check('PROOF_WORD','OK','比较','结果待核对');
 ctx.nativeResult=bad;await ctx.run('word');check('PROOF_WORD','FAIL','本机复排');
 ctx.nativeResult=()=>{throw Object.assign(Error(marker),{name:'AbortError'})};
 await ctx.run('wps');check('PROOF_WPS','CANCEL','本机复排');
 ctx.nativeResult=()=>({report:{}});await ctx.run('wps');check('PROOF_WPS','OK','显示结果');
 ctx.docx=bad;await ctx.run('wps');check('PROOF_WPS','FAIL','生成副本');
 await ctx.run('pdf');check('PROOF_PDF','OK','显示结果');
 ctx.readFile=bad;await ctx.run('json');check('PROOF_PDF','FAIL','读取');
 await ctx.openRecord({raw:JSON.stringify(doc)});check('SHELF_OPEN','OK','内容还原');
 await ctx.openRecord({id:marker});check('SHELF_OPEN','FAIL','读取');
 ctx.panel.hidden=true;await ctx.openRecord({raw:JSON.stringify(doc)});check('SHELF_OPEN','CANCEL','核对');
 await ctx.refresh();check('LEDGER_READ','OK','显示结果');
 ctx.editing=true;await ctx.refresh();check('LEDGER_READ','CANCEL','读取');
 ctx.archive.summary=bad;await ctx.refresh();check('LEDGER_READ','FAIL','读取');
 await ctx.restoreDraft(entry);check('RECOVER_DRAFT','OK','内容还原');
 ctx.viewing=null;await ctx.restoreDraft(entry);check('RECOVER_DRAFT','CANCEL','读取');
 ctx.archive.draft=bad;await assert.rejects(ctx.restoreDraft(entry));check('RECOVER_DRAFT','FAIL','读取');
 await ctx.sync();check('VAULT_SYNC','OK','核对');
 ctx.reconcile=()=>[marker];ctx.pull=bad;await ctx.sync();check('VAULT_SYNC','FAIL','内容还原','部分完成');
 ctx.pull=()=>{throw {waiting:true}};await ctx.sync();check('VAULT_SYNC','OK','核对','宿主未确认');
 ctx.pull=()=>{ctx.drop=true;return 0};await ctx.sync();check('VAULT_SYNC','CANCEL','写入');
 console.log('PASS',n,'synthetic stage outcomes. No host, cloud, PDF, Word or WPS was opened.');
})().catch(e=>{console.error(e);process.exitCode=1});
