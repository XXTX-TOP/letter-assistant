'use strict';
// Test the exact host drop callbacks, without opening a user file.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('src/word-editor.js','utf8');
const start=source.indexOf(' const acceptsFiles='), end=source.indexOf(' return {open,saved',start);
assert.ok(start>0&&end>start);
const actions={},state={open:''},calls=[];
const document={body:{classList:{add(){},remove(){}}},addEventListener:(name,fn)=>actions[name]=fn,
 querySelector:sel=>state.open&&sel.includes('#'+state.open+'[open]')?{}:null};
vm.runInNewContext(source.slice(start,end),{document,open:files=>calls.push(files[0].name)});
function drop(name,active) {
 state.open=active;
 const transfer={types:['Files'],files:[{name}]};
 const event={dataTransfer:transfer,preventDefault(){this.stopped=true}};
 actions.dragover(event);
 const before=calls.length;
 actions.drop(event);
 assert.equal(event.stopped,true);
 assert.equal(calls.length-before,active?0:1,active||'ordinary editor');
 assert.equal(transfer.dropEffect,active?'none':'copy');
}
drop('before.docx','');
drop('covered.docx','laLocaleDialog');
drop('covered.dotx','laRegionalDialog');
drop('after.docx','');
assert.deepEqual(calls,['before.docx','after.docx']);
console.log('PASS file drops respect both dialogs, ordinary Word imports still work');
