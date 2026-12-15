'use strict';
// A letter with two registrations must reopen identically from the local
// ledger and the portable archive. Pass the trusted source root as argv[2].
// Storage is simulated. No IndexedDB, real archive, user profile or DOM.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = path.resolve(process.argv[2] || path.join(__dirname, '../..'), 'src');
const rules = require(path.join(src, 'register.js'));
const { defaults, prepare, validateDraft } = require(path.join(src, 'letter.js'));

function section(file, start, end) {
  const source = fs.readFileSync(path.join(src, file), 'utf8');
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, 'Review function boundaries in ' + file);
  return source.slice(a, b);
}

function letterPaths() {
  assert.equal(typeof rules.snapshotFacts, 'function', 'Source lacks archive identity validation');
  const sandbox = vm.createContext({
    R: rules, rules, ensure: rules.ensure, prepare, validateDraft,
    reader: new TextDecoder('utf-8', { fatal: true }), MB: 1024 * 1024,
    bad: 'invalid fixture', projectDocs: { format: 'project-document/v1' },
  });
  for (const [file, a, b] of [
    ['editor.js', 'function validDraft(', 'function canReplace('],
    ['filing.js', 'async function draft(r)', 'async function compareVersions('],
    ['archive-pack.js', 'async function validateDrafts(', 'async function inspect('],
  ]) {
    vm.runInContext(section(file, a, b), sandbox, { filename: file, timeout: 500 });
  }
  return sandbox;
}

async function exercise(value) {
  const store = letterPaths();
  const raw = JSON.stringify(value);
  const hash = createHash('sha256').update(raw).digest('hex');
  const first = {
    id: 'one', family: 'test-family', version: 1, stamp: 5, events: 0,
    kind: rules.snapshotFacts(value, false).kind, output: 'Word', sha: 'product',
    draft: hash, photos: [], recipient: 'Group A', project: 'Old estimate',
  };
  const sent = rules.reduce(first, {
    action: 'dispatch', recipient: 'Group B', actor: 'tester',
    channel: 'offline', when: '2025-01-01T10:00',
  });
  const current = rules.reduce(sent, {
    action: 'correct', recipient: 'Group C', project: 'New estimate',
    when: '2025-01-02T10:00', note: 'synthetic correction',
  });
  assert.equal(first.recipient, 'Group A');
  assert.equal(current.recipient, 'Group C');
  assert.equal(current.events, 2);
  store.checked = async key => {
    assert.equal(key, hash);
    return new Blob([raw]);
  };
  let original = first;
  store.read = async (table, key) => {
    if (table === 'rows') {
      assert.equal(key, first.id);
      return current;
    }
    assert.equal(table, 'log');
    assert.deepEqual(Array.from(key), [first.id, 0]);
    return original && { original };
  };
  const reopened = await store.draft(current);
  assert.equal(reopened.to, value.to);
  assert.equal(reopened.body, value.body);
  assert.equal(reopened.footerMode, 'standard');
  original = null;
  await assert.rejects(store.draft(current), /完整的归档记录/);
  original = { ...first, draft: 'different' };
  await assert.rejects(store.draft(current), /完整的归档记录/);
  // Changing only the *original* recipient to today's recipient must fail.
  original = { ...first, recipient: current.recipient };
  await assert.rejects(store.draft(current), /首次归档/);

  function record(id, changes) {
    return { row: { ...current, id }, log: [{ original: { ...first, id, ...changes } }] };
  }
  let reads = 0;
  const payload = new Map([
    [hash, { async arrayBuffer() { reads++; return new Blob([raw]).arrayBuffer(); } }],
    ['product', new Blob(['PK\x03\x04'])],
  ]);
  async function validate(changes) {
    const records = new Map([['one', record('one')], ['two', record('two', changes)]]);
    return store.validateDrafts(records, payload);
  }
  await validate({});
  assert.equal(reads, 1, 'Identical draft should be parsed once for both registrations');
  await assert.rejects(validate({ recipient: current.recipient }), /首次归档/);
  await assert.rejects(validate({ kind: 'other' }), /首次归档/);
}

async function main() {
  const letter = {
    format: 'letter-assistant/v1', to: 'Group A', org: 'Sample Co',
    subject: 'Test letter', body: 'Synthetic body.', date: '2025-01-01',
  };
  const old = { ...defaults(), ...letter, version: 1, level: '普通', sync: true, embed: false, blocks: [] };
  for (const name of ['format', 'footerMode', 'numberYear', 'numberMonth']) delete old[name];
  await exercise(old);
  await exercise(letter);
  console.log('OK legacy and portable drafts, dispatch correction, shared-payload identity checks');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
