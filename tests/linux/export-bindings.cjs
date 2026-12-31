'use strict';
// Run once beside word-receipt-offline.cjs on the Linux packaging tree.
// Inspect the real adapter output, then drive the transformed Word and PDF actions.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const cwd = require('node:path').resolve(__dirname, '../..');
const [word, pdf, traced] = JSON.parse(execFileSync('python3', ['-IB', '-c', `
import json, runpy, sys
from pathlib import Path
sys.path.insert(0, "packaging")
adapt = runpy.run_path("packaging/linux/editor.py")["source"]
word, pdf = [Path("src", n).read_text(encoding="utf8") for n in ("editor.js", "project-editor.js")]
print(json.dumps([adapt("editor.js", word), adapt("project-editor.js", pdf), "PRINT_PREP" in pdf]))
`], {cwd, encoding:'utf8', timeout:10000, maxBuffer:2*1024*1024}));

function once(text, mark) {
  const i = text.indexOf(mark);
  assert(i >= 0 && i === text.lastIndexOf(mark), 'expected one ' + mark);
  return i;
}
new vm.Script(word);
new vm.Script(pdf);
const hook = once(word, 'return await saveLetterWordFile(blob,name,m,snapshot,draft,current)');
const fallback = once(word, "download(blob,name,'',filing.prepare(");
assert(hook < fallback);
assert.match(word.slice(word.lastIndexOf("if(location.protocol===", hook),hook),
             /^if\(location\.protocol==='letterapp:'\)\{remember\(\);$/);
const start = once(pdf, "$('printPdf').onclick=");
const end = pdf.indexOf('\n};', start);
const helper = once(pdf, 'async function saveA4Preview(');
assert(start < end && end < helper);
const action = pdf.slice(start, end+3);
once(action,'await saveA4Preview(version,stamp)');
assert.doesNotMatch(action,/messageHandlers|fromBody\s*===|onPrepared\s*\(|window\.print\(|filing\.beginPDF\(/);
assert.match(action,/if\(faces\.some\(/);

// Use the actual click handler and receipt helper with synthetic in-memory IO.
// Switch draft identity while the receipt is pending, without changing revision.
async function checkWord() {
  const start = once(word, "$('export').onclick=");
  const end = word.indexOf('\n};', start);
  const helper = once(word, 'async function saveLetterWordFile(');
  const project = once(pdf, 'async function exportWord(empty=false)');
  const close = pdf.indexOf('\n }\n', project);
  assert(start < end && end < helper && project < close);
  const btn = {reportValidity:()=>true, querySelector:()=>null};
  const draft = {subject:'Test',to:'Team',body:'Body',org:'Example',stem:'LH'};
  const other = {...draft,subject:'Other'};
  const io = [], messages = [];
  let active = draft;
  const context = {
    $:()=>btn, ready:()=>true, readyLogos:()=>true, blocks:[], one:x=>x,
    location:{protocol:'letterapp:'}, revision:1, letterIdentity:{}, stamp:1,
    projectUI:{active:false,stamp:1}, letterModel:x=>x, getDraft:()=>active, get:()=>active,
    check:()=>active, kind:'test', dailyReport:{kind:'daily'}, flush(){}, say(e){throw e},
    songReady:true, personalFonts:{ready:()=>true}, previewSync:{cancel(){}},
    fontProof:{mode:()=>'test',suffix:()=>'.docx',prepare:()=>true},
    documentCheck:{inspect:()=>true,record:()=>io.push('record')}, reviewLayout:()=>[],
    render(){},fileName:()=>'Example',nameFor:()=>'Example',docx:()=>({size:1}),
    remember(){active=other}, notify:s=>messages.push(s),
    document:{body:{classList:{contains:()=>false},appendChild(){}},createElement:()=>({remove(){}})},
    URL:{createObjectURL:()=>'blob:test',revokeObjectURL(){}},
    filing:{
      prepare:d=>d, digest:()=>'hash',
      capture:(_blob,_name,_key,d,wait)=>{io.push([d===draft,wait]);return 'pending'},
      saved:(id,ok,receipt)=>io.push([id,ok,receipt?.name])
    },
    window:{saveLetterWord(){context.letterIdentity={};return {status:'saved',sha:'hash',name:'Copy.docx'}}},
    download:(_blob,name,_key,d)=>io.push(['project',name,d===other])
  };
  vm.runInNewContext([word.slice(start,end+3),word.slice(helper),pdf.slice(project,close+3),
    'projectUI.exportWord=exportWord;'].join('\n'),context,{timeout:1000});
  await btn.onclick();
  assert.deepEqual(io,[[true,true],['pending',true,'Copy.docx']]);
  assert.match(messages.at(-1),/后续修改未写入/);
  assert.equal(btn.disabled,false);
  io.length=0;
  context.projectUI.active=true;
  await btn.onclick();
  assert.deepEqual(io,[['project','Example.docx',true],'record']);
  assert.equal(btn.disabled,false);
  console.log('PASS Word snapshot, late identity change, separate project Word route');
}

async function check() {
  await checkWord();
  const btn = {}, flags = new Set(), calls = [];
  const sheets = {childElementCount:1, querySelectorAll:q => q==='img'?[]:[{}]};
  let status = 'saved';
  const window = {
    webkit:{messageHandlers:{printDoc:{postMessage(){calls.push('mac')}}}},
    print(){calls.push('browser')},
    async savePreviewPDF(){calls.push(window.previewPDFCurrent()?'linux':'stale');return status}
  };
  function operation() {
    let done = false;
    const finish = result => { if(!done) calls.push(result); done=true };
    return {at(){}, ok:()=>finish('ok'), fail:()=>finish('failed'), cancel:()=>finish('cancel')};
  }
  const context = {
    window, $:id => id==='printPdf'?btn:sheets, printPhotos(){}, notify(){},
    letterLog:{operation}, revision:2, ready:()=>true, pdfPosition:false,
    previewSync:{preparePrint(){}}, songReady:true, personalFonts:{ready:()=>true},
    projectUI:{active:true,stamp:3,kind:'test',get:()=>({}),check:()=>({subject:'Sample'})},
    filing:{finishPDF(){calls.push('unexpected failure')}},
    document:{fonts:{load:async()=>[{}],ready:true},body:{classList:{
      contains:x=>flags.has(x),add:x=>flags.add(x),remove:x=>flags.delete(x)}}}
  };
  vm.runInNewContext(action+'\n'+pdf.slice(helper), context, {timeout:1000});
  // Supply the extra native-sheet parameter deliberately. Linux must never
  // take the Mac early return or retain the Mac page request.
  assert.equal(await btn.onclick(null,true,()=>calls.push('sheet')), undefined);
  assert.deepEqual(calls,traced?['linux','ok']:['linux']);
  assert.equal(btn.disabled,false);
  assert.equal(flags.size,0);
  assert(!('previewPDFCurrent' in window));
  // A normal button click cannot report a successful save after a document change or refusal.
  for (const [result,expected] of [['changed','cancel'],['canceled','cancel'],['blocked','failed']]) {
    status=result;
    calls.length=0;
    await btn.onclick();
    assert.deepEqual(calls,traced?['linux',expected]:['linux']);
    assert.equal(btn.disabled,false);
    assert.equal(flags.size,0);
    assert(!('previewPDFCurrent' in window));
  }
  console.log('PASS Linux PDF saved/changed/canceled/blocked, no Mac or browser dispatch, cleanup OK');
}
check().catch(e=>{console.error(e);process.exitCode=1});
