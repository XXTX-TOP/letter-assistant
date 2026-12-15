'use strict';
// Single cross-document scenario. Supply the reviewed desktop source as argv[2].
// Drive the actual handoff and save callbacks, with in-memory storage and DOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = path.resolve(process.argv[2] || path.join(__dirname, '../..'), 'src');

function part(file, from, to) {
  const source = fs.readFileSync(path.join(src, file + '.js'), 'utf8');
  const i = source.indexOf(from);
  const j = source.indexOf(to, i + from.length);
  assert(i >= 0 && j > i, 'Review source boundaries: ' + file + ' ' + from);
  return source.slice(i, j);
}

const code = [
  part('editor', 'function remember()', 'function resumeLetter('),
  part('editor', 'function ready(switching', 'function receiveLetterEdit('),
  part('editor', 'function restore(d)', "$('fresh').onclick"),
  part('project-editor', 'function flush()', 'function mayReplace('),
  part('draft-shelf', 'async function openRecord(', 'let request=0,photoList;'),
  part('register-ui', 'async function restoreDraft(r)', 'function comparePanel('),
].join('\n');

async function main() {
  const trace = [], fields = new Map(), noop = () => {};
  function $(id) {
    if (!fields.has(id)) fields.set(id, { value: '', dataset: {} });
    return fields.get(id);
  }
  const defaults = () => ({ body: '', blocks: [], level: '普通', sync: true, embed: true });
  const original = '工作联系函', project = 'simulation';
  const target = { ...defaults(), body: 'selected', blocks: [{ caption: 'one' }] };
  let queue = Promise.resolve(), finish, busy = false, allow = false;
  const c = {
    $, original, kind: project, projectDocs: { format: 'form' },
    items: new Map([[original, {}], [project, {}]]), defaults, ids: ['body'], blocks: [],
    revision: 0, savedRevision: 0, unwritten: true, stamp: 1, pending: 0, largeJob: null,
    storeTimer: null, saveTimer: null, renderTimer: null, letterWrite: null, lastKey: 'last',
    active: () => c.kind !== original, get: () => ({ kind: c.kind, body: 'pending' }),
    api: { normalize: d => d }, getDraft: () => ({ ...defaults(), body: $('body').value, blocks: c.blocks }),
    window: { letterPeers: { guard: () => false } },
    document: { body: { classList: { contains: () => false } }, querySelectorAll: () => [], querySelector: () => ({}) },
    pane: { hidden: false }, panel: { hidden: false }, viewing: { id: 'row' }, note: {},
    message: noop, notify: noop, say: noop, close: () => trace.push('close'),
    validateDraft: d => d, filing: { reset: noop }, workspace: { leave: noop, resetPaste: noop },
    formatUI: { forget: noop, load: d => trace.push('load-' + d.body) },
    workForms: { resident: { kinds: [] } }, special: null, draftShelf: { title: () => '' },
    confirm: () => { trace.push('confirm'); return allow; },
    clearTimeout: noop, cancelAnimationFrame: noop, persist: noop, syncLetterCenter: noop,
    resetMetrics: noop, refreshPicker: noop, showBlocks: noop, render: () => trace.push('render'),
    resumeLetter: () => trace.push('unsolicited-resume'),
    archive: { original: async () => c.viewing, draft: async () => target,
               resume: () => trace.push('link-original') },
    photoDrafts: {
      get busy() { return busy; }, checkWriter: noop, active: () => true,
      large: d => d.kind === project || !!d.blocks.length,
      willReplace: kind => trace.push(kind === original ? 'replace' : 'wrong-slot'),
      flush: () => queue, read: async () => target,
      save(d) {
        assert(!busy, 'Overlapping writes');
        trace.push('save-' + d.body);
        busy = true;
        const receipt = new Promise(resolve => { finish = resolve; });
        queue = receipt.then(noop, noop).finally(() => { busy = false; });
        return receipt;
      },
    },
  };
  vm.createContext(c);
  vm.runInContext(code, c, { timeout: 500 });
  c.projectUI = {
    get active() { return c.active(); }, get unwritten() { return c.unwritten; },
    get stamp() { return c.stamp; }, flush: c.flush, openLetter: c.openLetter,
  };
  async function attempt(success, edit) {
    const action = c.openRecord({ id: 'choice' });
    await new Promise(setImmediate);
    assert.equal(busy, true);
    if (edit) c.stamp++;
    finish(success);
    await action;
    assert.equal(c.kind, project);
    assert.equal(c.unwritten, !success || edit);
    assert.equal(c.revision, 0);
  }
  await attempt(false, false); // The write failed.
  await attempt(true, true);   // The receipt is for an older revision.
  await attempt(true, false);  // Destination has a hidden photo draft. Cancel.
  assert.deepEqual(trace, ['save-pending', 'save-pending', 'save-pending', 'confirm']);

  allow = true;
  await c.restoreDraft(c.viewing);
  assert.deepEqual(trace.slice(4), ['confirm', 'replace', 'load-selected', 'render',
                                    'save-selected', 'link-original', 'close']);
  assert.equal(c.kind, original);
  assert.equal(c.revision, 1);
  assert.notEqual(c.savedRevision, c.revision);
  assert.equal(c.blocks[0].caption, 'one');
  finish(true);
  await queue;
  assert.equal(c.savedRevision, c.revision);
  console.log('OK stale receipt, failure, hidden destination cancellation, one archived letter restored');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
