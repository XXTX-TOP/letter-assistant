// No user files. Exercise the page function called by applicationShouldTerminate.
'use strict';
const {readFileSync}=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const events={}, listen=(name,cb)=>{events[name]=cb}, noop=()=>{};
let release, dirty=false;
const window={addEventListener:listen,letterRegional:{hasUnsaved:()=>dirty}},
 ctx={window,document:{body:{classList:{contains:()=>false}},addEventListener:listen},$:()=>({disabled:false}),
 projectUI:{flush:noop},revision:0,savedRevision:0,activeSaves:0,pending:0,pdfPosition:null,wordSession:{},
 photoDrafts:{flush:()=>new Promise(done=>{release=done}),otherWrite:noop},filing:{flush:noop,failures:new Set()},
 proofCenter:{},backupUI:{}};
vm.runInNewContext(readFileSync('src/finish-writes.js','utf8'),ctx);
(async()=>{
 const pending=window.letterFinishWrites();
 dirty=true;
 release();
 assert.match(await pending,/地区文稿/);
 const ev={preventDefault(){this.prevented=true}};
 events.beforeunload(ev);
 assert.equal(ev.prevented,true);
 dirty=false;
 const clean=window.letterFinishWrites();release();assert.equal(await clean,'');
 ctx.projectUI.unwritten=true;
 const ordinary=window.letterFinishWrites();release();assert.match(await ordinary,/最新修改/);
 console.log('PASS regional edit during close, beforeunload, clean draft, retained main draft protections');
})().catch(e=>{console.error(e);process.exitCode=1});
