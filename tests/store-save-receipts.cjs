// Single request path only. Never open a browser, real ledger or native picker.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { webcrypto, createHash } = require('node:crypto');

const read = file => fs.readFileSync(path.join(__dirname, '..', 'src', file + '.js'), 'utf8');
function between(source, start, end) {
  const i = source.indexOf(start), j = source.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, 'Missing production boundary ' + start);
  return source.slice(i, j);
}
const ledger = read('filing');
assert.equal(ledger.split('function queue(bundle){').length, 2);
const out = [], numbers = [], notices = [], button = {};
let dirtyChecks = 0;
class Reader {
  async readAsDataURL(blob) {
    this.result = 'data:;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
    this.onload();
  }
}
const handlers = {};
const env = vm.createContext({
  crypto: webcrypto, dispatchRules: {}, window: { webkit: { messageHandlers: handlers } },
  FileReader: Reader, notify: s => notices.push(s), $: name => {
    assert.equal(name, 'saveWord');
    return button;
  },
  updateDirty: () => dirtyChecks++,
  documentCheck: { record: ref => numbers.push(ref) },
  enqueue: bundle => out.push(bundle)
});
// Intercept just the handoff to IndexedDB. Run capture, saved and both
// original JS callbacks, including request IDs and dirty state, unchanged.
vm.runInContext([
  ledger.replace('function queue(bundle){', 'function queue(bundle){return enqueue(bundle);'),
  read('save-client'),
  between(read('editor'), 'let activeSaves=', 'function fileName('),
  'let active={},waiting=null;const wordSession={saved};',
  between(read('word-editor'), ' function saved(id,success,out)', ' async function saveDocument('),
  'globalThis.probe={download,saved,arm:item=>{waiting=item},pending:()=>filing.pending+activeSaves};'
].join('\n'), env);
const {download,saved,arm,pending} = env.probe;
const data = Buffer.from('仅用于测试，不计入发文台账。\n'.repeat(125));
const blob = new Blob([data]);
const sha = createHash('sha256').update(data).digest('hex');
const source = { saved:'原稿', value:'修改后' };
const meta = Object.freeze({number:'DEMO-0001',title:'照明巡查'});
const name = '临时副本.docx';
const archive = Object.freeze({meta,name});
let next = 0;
async function attempt(scenario) {
  const id = String(++next);
  const token = 'test-' + next, chunks = [], ops = [];
  arm({id,snapshot:[[source,source.value,null,null,null]]});
  button.disabled = true;
  handlers.fileStream = { async postMessage(request) {
    const {op} = request;
    ops.push(op);
    if (op === 'begin') {
      assert.equal(request.size, blob.size);
      if (scenario === 'cancel') return {cancelled:true};
      return {id:token,chunk:1024};
    }
    assert.equal(request.id, token);
    if (op === 'part') {
      if (request.index === 1 && scenario === 'part') throw Error('write refused');
      assert.equal(request.index, chunks.length);
      chunks.push(Buffer.from(request.data,'base64'));
      return Buffer.concat(chunks).length;
    }
    if (op === 'cancel') return true;
    assert.equal(op, 'commit');
    assert.deepEqual(Buffer.concat(chunks), data);
    if (scenario === 'commit') throw Error('destination replaced');
    if (scenario === 'malformed') return {name};
    return {name:'本地副本.docx',sha};
  }};
  const ok = await download(blob,name,id,archive);
  assert.equal(ok, scenario === 'succeeded');
  assert.equal(button.disabled,false);
  assert.equal(pending(),0);
  assert.equal(notices.length,next);
  if (!ok) {
    assert.equal(ops.at(-1), scenario==='cancel'?'begin':scenario==='malformed'?'commit':'cancel');
    assert.match(notices.at(-1), scenario==='cancel'? /已取消/:/仍保留/);
    saved(id,true,{name:'迟到的回复.docx',sha});
    assert.equal(dirtyChecks,0);
    assert.equal(source.saved,'原稿');
    assert.equal(source.value,'修改后');
    assert.equal(numbers.length,0);
    assert.equal(out.length,0);
    console.log('LA02',scenario,'pending=0 archived=0 changes retained');
  }
}
(async () => {
  for (const failure of ['cancel','part','commit','malformed']) await attempt(failure);
  await attempt('succeeded');
  saved(String(next),true,{name,sha});
  assert.equal(source.saved,source.value);
  assert.equal(dirtyChecks,1);
  assert.equal(numbers.length,1);
  assert.equal(numbers[0].no,meta.number);
  assert.equal(out.length,1);
  assert.equal(out[0].mode,'saved');
  assert.equal(out[0].diskSha,sha);
  assert.equal(out[0].file,blob);
  assert.equal(out[0].name,'本地副本.docx');
  console.log('LA02 retry pending=0 enqueued=1 identical bytes, duplicate reply ignored');
})().catch(error => {console.error(error);process.exitCode=1;});
