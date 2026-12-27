// Run with node --test tests/mac-context-privacy.cjs. Synthetic data only.
'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

// Reuse the native bridge fixture and compiled dictionaries, without running
// its cases. Load the actual contextual resolver in the same isolated realm.
const fixture = require.resolve('./native-suggestion-options.cjs');
const source = fs.readFileSync(fixture, 'utf8');
const end = source.indexOf('\nconst choices=');
assert(source.includes('function mount(') && end > source.indexOf('function mount('));
const mount = vm.compileFunction(source.slice(0, end) + '\nreturn mount;',
  ['require', '__dirname'], { filename: fixture })(require, __dirname);
const context = new vm.Script(fs.readFileSync(require.resolve('../src/context-completion.js'), 'utf8'));
function open(...args) {
  const t = mount(...args);
  context.runInContext(t.ctx);
  return t;
}

// Assertions belong outside postMessage, where the optional bridge cannot
// swallow them. Inspect every suggestion, including superseded offers.
function deliver(t, text, start = text.length, beforeDrain) {
  const count = t.hints().length;
  const edits = t.edits.length;
  t.send(text, start);
  beforeDrain?.();
  t.tick(); // also checks zero model calls and delivers cancelled timers
  assert.equal(t.el.value, text);
  assert.deepEqual([t.el.selectionStart, t.el.selectionEnd], [start, start]);
  assert.deepEqual(t.edits.slice(edits), ['beforeinput', 'input']);
  const replies = t.hints().slice(count);
  for (const m of replies) {
    assert.equal(m.seq, t.edits.length / 2);
    assert.equal(m.start, start);
    assert.equal(typeof m.session, 'string');
    const keys = ['op', 'session', 'seq', 'start', 'suffix'];
    if (m.alternatives) keys.push('alternatives');
    if (m.ranked === true) keys.push('ranked');
    assert.deepEqual(Object.keys(m).sort(), keys.sort());
    assert.equal(typeof m.suffix, 'string');
    const options = m.alternatives ?? [];
    if (m.alternatives) {
      assert(Array.isArray(options) && options.length >= 2 && options.length <= 5);
      assert.equal(new Set(options).size, options.length);
      if (m.ranked) assert.equal(m.suffix, options[0]);
    }
    for (const option of [m.suffix, ...options]) {
      assert.equal(typeof option, 'string');
      assert(option.length <= t.el.maxLength - text.length);
    }
  }
  return replies;
}
function multi(replies, topic) {
  assert.equal(replies.length, 1);
  const [m] = replies;
  assert.equal(m.ranked, true);
  assert(m.alternatives?.length >= 2);
  assert.match(m.suffix, topic);
  return m;
}
function withdrawn(old, replies) {
  assert.equal(replies.length, 1);
  const [m] = replies;
  assert.deepEqual(m, {op:'suggest', session:old.session, seq:old.seq+1, start:m.start, suffix:''});
}
function texts(replies) {
  return replies.flatMap(m => [m.suffix, ...(m.alternatives ?? [])]).join('|');
}

test('01 跨句联系函主动给出多个排水建议，未选择不写入', () => {
  multi(deliver(open(), '排水管积水。请'), /排水|疏通|管网/u);
});
test('02 当前句出现联系人时撤回已有建议', () => {
  const t = open();
  const m = multi(deliver(t, '电梯异响。请'), /电梯/u);
  withdrawn(m, deliver(t, '电梯异响。联系人陈照明，请'));
});
test('03 当前句的账号标签夹零宽字符也须保护', () => {
  assert.deepEqual(deliver(open(), '电梯异响，账\u200b号为模拟甲，请'), []);
});
test('04 前句报修人姓名中的专业词不能生成维修任务', () => {
  const replies = deliver(open(), '报修人：陈照明。请');
  assert.doesNotMatch(texts(replies), /陈|照明|灯具|线路|检修/u);
});
test('05 前段账号不能成为下段主题，允许普通短词补全', () => {
  const replies = deliver(open(), '账\u200b号：模拟电梯甲。\n请');
  assert.doesNotMatch(texts(replies), /账号|模拟|电梯|维保|检修|轿厢/u);
});
test('06 未发现故障不应建议派修', () => {
  assert.deepEqual(deliver(open(), '现场未发现电梯故障。').map(m => m.suffix), []);
});
test('07 已闭环不应重新生成维保任务', () => {
  assert.deepEqual(deliver(open(), '电梯异响已闭环。').map(m => m.suffix), []);
});
test('08 中间一句明确无需跟进，下一句不再沿用旧任务', () => {
  const replies = deliver(open(), '电梯异响。明确无需跟进。请');
  assert.doesNotMatch(texts(replies), /电梯|维保|到场|检修/u);
});
test('09 旧事项已解决不压制新问题的多选建议', () => {
  const replies = deliver(open(), '电梯故障已解决。排水管积水。请');
  multi(replies, /排水|管网|疏通/u);
  assert.doesNotMatch(texts(replies), /电梯|维保/u);
});
test('10 文种改变后撤回已显示的通知建议，拦截排队中的旧请求', () => {
  const t = open('docBody', 180, '对外通知');
  const m = multi(deliver(t, '电梯异响。请'), /电梯/u);
  const text = '电梯异响。请各位业主';
  const replies = deliver(t, text, text.length, () => { t.ctx.projectUI.kind = '会议纪要'; });
  withdrawn(m, replies);
  assert.equal(t.ctx.letterFormFields.owns(t.el), false);
});
test('11 段末建议扣除后段所占容量，刚好容纳的候选完整保留', () => {
  const prefix = '排水管积水。请', tail = '\n下段', fit = '排查管网堵塞情况。';
  const t = open('body', prefix.length + tail.length + fit.length);
  deliver(t, tail);
  const m = multi(deliver(t, prefix + tail, prefix.length), /排水|管网/u);
  assert(m.alternatives.includes(fit));
});
test('12 剩余容量为零，即使有新话题也只撤回旧建议', () => {
  const text = '排水管积水。请', rest = '协助处理。现场发现电梯故障。请';
  const t = open('body', text.length + rest.length);
  const m = multi(deliver(t, text), /排水|疏通|管网/u);
  withdrawn(m, deliver(t, text + rest));
});
