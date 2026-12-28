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

async function main() {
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
