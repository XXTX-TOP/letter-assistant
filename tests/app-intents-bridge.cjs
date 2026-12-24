// Fixed JavaScript bridge only: synthetic editor state, no real documents.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const source = fs.readFileSync('packaging/main.swift', 'utf8');
const within = source.slice(source.indexOf('private func offerShortcut'), source.indexOf('@objc private func installWordAddin'));
const match = within.match(/callAsyncJavaScript\("""\s*([\s\S]*?)\s*""", arguments/);
assert.ok(match, 'fixed handoff bridge exists');
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
const invoke = new AsyncFunction('kind','document','dispatchHub','letterGuide','projectDocs','projectUI','pending',match[1]);
const allowed = ['工作联系函','通知','请示','报告','函'];
const make = (opts = {}) => {
 const called = [];
 const document = {readyState:'complete',body:{classList:{contains:()=>!!opts.reading}},
                   querySelector:()=>opts.modal?{}:null};
 const projectUI = { choose:(...args)=>{called.push(args); return !opts.refused;} };
 return {called,run:kind=>invoke(kind,document,{active:!!opts.dispatch},{active:!!opts.guide},
  {catalog:{items:new Set(opts.catalogMissing?[]:allowed)}},projectUI,false)};
};
(async()=>{
 for(const kind of allowed){
  const v=make();assert.equal(await v.run(kind),true);assert.deepEqual(v.called,[[kind]]);
 }
 for(const kind of ['项目合同','签发','https://example.invalid','',null]){
  const v=make();assert.equal(await v.run(kind),false);assert.deepEqual(v.called,[]);
 }
 for(const opts of [{reading:true},{dispatch:true},{guide:true},{modal:true},{catalogMissing:true}]){
  const v=make(opts);assert.equal(await v.run('通知'),false);assert.deepEqual(v.called,[]);
 }
 const refused=make({refused:true});assert.equal(await refused.run('通知'),false);
 assert.deepEqual(refused.called,[['通知']]); // existing editor protection decides
 assert.ok(!match[1].includes('fresh(') && !match[1].includes('openDraft(') && !match[1].includes('exportWord('));
 console.log('PASS typed template handoff: five allowed, rejected unsafe/busy, preserved guard, no fresh/export/overwrite calls');
})().catch(err=>{console.error(err);process.exitCode=1;});
