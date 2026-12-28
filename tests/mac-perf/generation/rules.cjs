// Test-only rule baseline. The host is synthetic, the form and catalog are real.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const fixed = fs.readFileSync(path.join(__dirname,'fixed12.json'));
assert.equal(crypto.createHash('sha256').update(fixed).digest('hex'),
 '6c77894206848340f85b87f1ea001bfa4e29fe873599fdb03faadcd64e0a89eb');
const filename = path.resolve(__dirname, '../../mac-field-guard-m.cjs');
const src = fs.readFileSync(filename,'utf8');
const head = src.indexOf('const prose='), start = src.indexOf('function addExperiment(t)');
const end = src.indexOf('for(const kind of', start);
assert(head > 0 && start > head && end > start);
const {fixture, addExperiment} = vm.compileFunction(src.slice(0,head) + src.slice(start,end) +
 '\nreturn {fixture,addExperiment}', ['require','__dirname'], {filename})(
 require('node:module').createRequire(filename), path.dirname(filename));

// Keep the original 12-sentence proof separate. The signed preview worker
// never receives a list or the expected answer. Use a frozen, new fixture
// and measure what the real bridge would send at each committed position.
async function continuation() {
 const holdout = fs.readFileSync(path.join(__dirname,'continuation-cases.json'));
 assert.equal(crypto.createHash('sha256').update(holdout).digest('hex'),
  'fd0ae05f4060cc8561a1409a49ac325c1c8766f104093b01e32d957984ea4056');
 for (const [index,[category,line]] of JSON.parse(holdout).entries()) {
  const ordinary=fixture(),preview=fixture();
  const id=preview.semantic.registration();
  assert.ok(id); assert.equal(preview.semantic.beginPrediction(id),id);
  ordinary.open(); preview.open();
  for(let pos=1;pos<=8;pos++){
   const prefix=line.slice(0,pos),answers=[];
   for(const f of [ordinary,preview]){
    f.messages.length=0;f.edit(prefix,pos,true);await f.advance(0);
    assert.equal(f.body.value,prefix);
    assert.equal(f.body.selectionStart,pos);assert.equal(f.body.selectionEnd,pos);
    assert.equal(f.requests.length,0);
    const sent=f.messages.filter(x=>x.op==='suggest');
    assert(sent.length<=1);answers.push(sent[0]||{});
   }
   const [off,on]=answers;
   assert.equal(off.prediction,undefined);
   assert.equal(on.suffix??'',off.suffix??'');
   assert.deepEqual([...(on.alternatives||[])],[...(off.alternatives||[])]);
   for(const key of ['ranked','previewChoices'])assert.equal(!!on[key],!!off[key]);
   const info=on.prediction;
   if(info)assert.deepEqual({...info},{field:'body',kind:'工作联系函',prefix,grant:id});
   if(pos>=5)console.log(JSON.stringify({case:index,pos,category,eligible:!!info,
    primary:off.suffix||'',alternatives:off.alternatives||[]}));
  }
 }
}
async function main() {
 if(process.argv[2]==='--preview')return continuation();
 for (const [index,line] of JSON.parse(fixed).entries()) {
  for (const mode of ['standard','experimental']) {
   const f = fixture('工作联系函');
   if (mode === 'experimental') addExperiment(f).change(true);
   f.open();
   for (let pos=1; pos<=8; pos++) {
    const prefix = line.slice(0,pos);
    f.messages.length=0;
    f.edit(prefix);
    await f.advance(0);
    assert.equal(f.body.value,prefix);
    assert.equal(f.body.selectionStart,pos);
    assert.equal(f.body.selectionEnd,pos);
    assert.equal(f.payloads().length,0);
    if (pos<5) continue;
    const responses = f.messages.filter(m => m.op === 'suggest');
    assert(responses.length<=1);
    const [hint] = responses;
    const primary = hint?.suffix || '';
    const choices = [...new Set([primary, ...hint?.alternatives||[]].filter(Boolean))];
    console.log(JSON.stringify({case:index,pos,mode,expected:line[pos],
      primary:primary[0]||'',next:choices.slice(0,3).map(choice=>choice[0])}));
   }
  }
 }
}
main().catch(error=>{console.error(error);process.exitCode=1});
