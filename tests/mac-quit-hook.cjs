'use strict';
// Execute the installed close hook against a disposable event target. A
// successful callback cannot stand in for an absent hook or discarded edits.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('packaging/main.swift','utf8');
const body=source.slice(source.indexOf('func applicationShouldTerminate('),source.indexOf('@objc private func quitTimedOut'));
const script=body.match(/web\.callAsyncJavaScript\((?:"""([\s\S]*?)"""|"([^"]+)"),arguments:/);
assert(script,'one quit script inside applicationShouldTerminate');
const check=(document,window)=>vm.runInNewContext('(async()=>{'+(script[1]||script[2])+'})()', {document,window});
async function run(){
 const document=Object.assign(new EventTarget(),{readyState:'loading'}),window={};
 let checks=0;
 const answer=check(document,window);
 window.letterFinishWrites=async()=>{checks++;return 'unsaved revision'};
 document.dispatchEvent(new Event('DOMContentLoaded'));
 assert.equal(await answer,'unsaved revision');
 document.dispatchEvent(new Event('DOMContentLoaded'));
 assert.equal(checks,1);
 document.readyState='interactive';
 await assert.rejects(check(document,{}),/letterFinishWrites/);
 window.letterFinishWrites=async()=>{throw Error('failed close receipt')};
 await assert.rejects(check(document,window),/failed close receipt/);
 document.readyState='complete';
 window.letterFinishWrites=async()=>{checks++;return ''};
 assert.equal(await check(document,window),'');
 assert.equal(checks,2);
 assert.match(body,/timeInterval:12,/);
 console.log('PASS installed close script waits for readiness, preserves refusal, error and success');
}
const deadline=setTimeout(()=>{throw Error('close hook stalled')},2500);
run().then(()=>clearTimeout(deadline),e=>{clearTimeout(deadline);console.error(e);process.exitCode=1});
