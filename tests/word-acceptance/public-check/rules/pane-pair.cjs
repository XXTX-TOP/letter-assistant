'use strict';
// Replay the two private, synthetic report downloads without a browser or Office host.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {inspectPane}=require('./pane');
const records=require('./recordings.json');
const sha=data=>createHash('sha256').update(data).digest('hex');
const candidate='36bfb6297e40e9e27e114048f01ae6981a6752a012b0e640aae412e6c935edb9';

function reference(dir,key,python=process.env.PYTHON||'python3') {
  assert.ok(['one','four'].includes(key));
  const helper=path.resolve(__dirname,'../..');
  const {snapshot,xml}=JSON.parse(execFileSync(python,['-B','-c',
    "import sys,json; from pathlib import Path; sys.path[:0]=[sys.argv[1],sys.argv[2]]; "+
    "from documents import parts,sample,MAIN; from word_parts import snapshot; "+
    "data=sample(Path(sys.argv[3]),sys.argv[4],'edited'); "+
    "print(json.dumps(dict(snapshot=snapshot(data),xml=parts(data)[MAIN].decode())))",
    helper,path.resolve(__dirname,'..'),dir,key],{encoding:'utf8'}));
  const input=key==='one'?records.one:records.date;
  assert.equal(snapshot.sha256,input.docxSHA256);
  return {snapshot,input,xml};
}

function checkPair(key,hidden,included,{snapshot,input}) {
  const opts={simulated:true,reference:{snapshot,input}};
  const limited=inspectPane(hidden.item,{simulated:true,get reference(){throw Error('unexpected field lookup');}});
  assert.equal(limited.fields,'unverified');
  assert.equal(limited.reportedSignature,'together');
  assert.equal(limited.signature,'unverified');
  assert.equal(limited.pageCount,key==='one'?1:2);
  const full=inspectPane(included.item,opts);
  assert.equal(full.fields,'matching-text');
  assert.equal(full.pageCount,limited.pageCount);
  assert.equal(full.media,'unverified');
  assert.equal(full.footer,'unverified');
  assert.equal(full.hostVerified,false);
  assert.equal(full.issues.filter(x=>x.level==='difference').length,0);
  const wrong=JSON.parse(JSON.stringify(included.item));
  wrong.paragraphs[2].text=wrong.paragraphs[2].text.replace('007','008');
  const stale=inspectPane(wrong,opts);
  assert.equal(stale.fields,'unverified');
  assert.equal(stale.issues.find(i=>i.code==='pane.storyMismatch').location.paragraph,3);
  assert.doesNotMatch(JSON.stringify(stale),/LAB-2026|示例物业|模拟协作/u);
  assert.equal(limited.signatureBasis,'reported-only');
  assert.equal(full.signatureBasis,'page-text');
  const conflict=JSON.parse(JSON.stringify(included.item));
  const page=conflict.pages.at(-1);
  page.text='不匹配的合成记录';page.length=page.text.length;
  const unverified=inspectPane(conflict,opts);
  assert.equal(unverified.signature,'unverified');
  assert.equal(unverified.issues[0].code,'pane.signature');
  return {limited,full,stale,unverified};
}

function readback(dir,reports) {
  const load=key=>fs.readFileSync(path.join(reports,key+'.json'));
  const saved=JSON.parse(load('receipt'));
  const {key}=saved;
  const ref=reference(dir,key);
  assert.equal(saved.source,'simulated Office.js');
  assert.equal(saved.hostVerified,false);
  assert.equal(saved.manifest,candidate);
  assert.equal(saved.cleared,true);
  assert.equal(saved.writes,0);
  assert.equal(saved.selectionWrites,0);
  assert.equal(saved.hashes.docx,ref.input.docxSHA256);
  const capture=key=>{
    const raw=load(key);
    assert.equal(sha(raw),saved.hashes[key]);
    return {item:JSON.parse(raw),raw};
  };
  const hidden=capture('hidden'),included=capture('withText');
  assert.doesNotMatch(hidden.raw.toString('utf8'),/示例物业|模拟协作|LAB-2026|示意图|本函为|2026年12月|<w:|"text":/u);
  const {limited,full,stale,unverified}=checkPair(key,hidden,included,ref);
  return {key,source:saved.source,hostVerified:false,hiddenFields:limited.fields,
    hiddenSignature:limited.signatureBasis,explicitFields:full.fields,
    explicitSignature:full.signatureBasis,paragraphs:ref.snapshot.paragraphs.length,
    wrongDocument:stale.fields,conflictingSignature:unverified.signature,media:full.media,footer:full.footer,
    recordedWrites:saved.writes,recordedSelectionWrites:saved.selectionWrites};
}

if (require.main===module) console.log(JSON.stringify(readback(...process.argv.slice(2)),null,2));
module.exports = {reference,checkPair,candidate,sha};
