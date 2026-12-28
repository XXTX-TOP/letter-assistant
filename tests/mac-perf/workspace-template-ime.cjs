// node tests/mac-perf/workspace-template-ime.cjs
// Run the entire macOS adapter with synthetic controls. No browser, window,
// storage, clipboard or application files other than the adapter itself.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../../src/mac-workspace.js'), 'utf8');

function fixture() {
  const state = { kind: '原稿', pin: '原稿', text: '原稿正文', paper: true, reading: false,
    pending: false, composing: false, modal: false, printing: false, allow: true };
  const events = [];
  const controls = new Map();
  const el = id => {
    if (!controls.has(id)) controls.set(id, {textContent: id, disabled: false});
    return controls.get(id);
  };
  const choose = title => {
    events.push(title);
    if (!state.allow) return false;
    state.kind = state.pin = title;
    state.text = '新稿正文';
    return true;
  };
  const button = {textContent: '常用甲', click: () => choose('常用甲')};
  Object.assign(el('quickTypes'), {
    children: [button], querySelectorAll: () => [button],
    querySelector: () => ({textContent: state.pin})
  });
  el('themeMenu').querySelector = () => ({dataset:{theme:'system'}});
  const context = {
    window: {webkit:{messageHandlers:{letterDesktop:{postMessage(){}}}}},
    document: {
      body: {classList:{contains: name => name === 'reading' && state.reading}},
      documentElement: {classList:{
        contains: name => name === 'macOffice' || state.paper,
        toggle: (name, value) => { if (name === 'macPaperOnly') state.paper = value; }
      }},
      activeElement: el('body'), addEventListener(){},
      querySelector: selector => selector === 'dialog[open]' && state.modal,
      querySelectorAll: () => state.overlay ? [{getClientRects: () => [1]}] : []
    },
    $: el, MutationObserver: class { observe(){} },
    requestAnimationFrame: () => 1, schedulePreviewView(){},
    officeFaces: {list:[]}, dispatchHub: {get active(){return state.dispatch;}}, letterGuide:{get active(){return state.guide;}},
    filing: {get printing(){return state.printing;}},
    previewSync: {get imePending(){return state.pending;},
      composing: target => target === el('body') && state.composing},
    projectDocs: {catalog:{items:new Map([['全部乙', {group:'合成', guide:''}]])}},
    projectUI: {get kind(){return state.kind;}, choose}
  };
  const run = vm.runInNewContext(source + '\nmacWorkspace', context);
  return {state, events, run, button};
}

for (const [route, title] of [['template','全部乙'], ['pinned','常用甲']]) {
  for (const reason of ['pending','composing','reading','printing','modal','overlay','dispatch','guide']) {
    const {state, events, run} = fixture();
    state[reason] = true;
    const before = {...state};
    const reply = run(route, title);
    assert.deepEqual(events, [], route + ' dispatched during ' + reason);
    assert.deepEqual(state, before, route + ' changed draft or view during ' + reason);
    assert.notEqual(reply, true);
    state[reason] = false;
    state.text = '已确认的原稿';
    assert.equal(run(route, title), true);
    assert.deepEqual(events, [title]);
    assert.equal(state.kind, title);
    assert.equal(state.paper, false);
  }
  const {state, events, run} = fixture();
  state.allow = false; // The existing draft switch / save confirmation declined.
  assert.notEqual(run(route, title), true);
  assert.equal(state.kind, '原稿');
  assert.equal(state.text, '原稿正文');
  assert.equal(state.paper, true);
  assert.deepEqual(events, [title]);
  assert.notEqual(run(route, '不存在'), true);
  assert.deepEqual(events, [title]);
}
// A pinned group uses a different visible label from the underlying subtype.
{
  const {state, button, run} = fixture();
  button.click = () => { state.kind = '甲的子类型'; state.pin = button.textContent; };
  assert.equal(run('pinned', button.textContent), true);
  assert.equal(state.kind, '甲的子类型');
}
const {button, events, run, state} = fixture();
button.disabled = true;
assert.notEqual(run('pinned', button.textContent), true);
assert.deepEqual(events, []);
state.pending = true;
run('view','toggle');
assert.equal(state.paper, false, 'template guard must not swallow unrelated commands');
console.log('PASS both template routes, IME, reading, modal, printing, cancellation, disabled, retry and view toggle');
