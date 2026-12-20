'use strict';
// Usage: node tests/integration/registration-boundaries.cjs <trusted source root>
// Pure comparisons plus portable archive tests using ephemeral maps only.
const assert = require('node:assert/strict');
const path = require('node:path');
const source = path.resolve(process.argv[2] || path.join(__dirname, '../..'));
const rules = require(path.join(source, 'src/register.js'));
const { checkSnapshot } = rules;
assert.equal(typeof checkSnapshot, 'function', 'Source lacks snapshot validation');

// A missing room, floor or building cannot erase a known unit, and vice versa.
// Use positional labels as well as compact IDs. Preserve leading zeroes.
const pairs = [
  ['unit-at-positive', '71栋2单元0316室', '71栋3单元2层待核', false],
  ['unit-at-negative', '71栋2单元0316室', '71栋3单元负二层待核', false],
  ['unit-with-unknown-building', '待核栋3单元0316室', '71栋2单元-1层0316室', false],
  ['unit-with-unknown-room', '71栋3单元____室', '71栋2单元4层0316室', false],
  ['unit-both-pending-room', '71栋3单元待定', '71栋2单元负1层未知', false],
  ['floor-known', '71栋2单元负1层待核', '71栋1层0316室', false],
  ['room-leading-zero', '71栋待核单元0316室', '71栋2单元负1层316室', false],
  ['building-known', '72栋2单元待核', '71栋2单元负1层0316室', false],
  ['same-unit', '71栋2单元0316室', '71栋2单元负2层待核', true],
  ['same-fullwidth', '７１幢２单元待核', '71栋2单元2层0316室', true],
  ['room-explicit-unit-unknown', '71栋待核单元0316室', '71栋2单元负1层0316室', true],
  ['floor-alias', '71栋2单元负一层0316室', '71号楼2单元－１层0316室', true],
  ['all-unknown', '待核', '71栋2单元负1层0316室', true],
  ['level-at-unknown-unit', '71栋负二层待核', '71栋2单元二层0316室', false],
  ['floor-missing-room', '71栋2单元2层待核', '71栋负二层0316室', false],
  ['fully-known-short', '71栋2单元0316室', '71-2-0316', true],
  ['two-flats-known', '71栋2单元0316室', '71栋3单元0316室', false],
  ['positive-vs-negative-Chinese', '71栋2单元负二层待核', '71栋二层0316室', false],
  ['negative-vs-positive-Chinese', '71栋2单元二层待核', '71栋负二层0316室', false],
  ['paired-unknown-tail', '71栋3单元', '71栋2单元-1层0111室', false],
  ['single-room-ending', '71栋3单元待核室', '71栋2单元负一层116室', false],
  ['fallback-na', '71栋3单元待核实', '71栋2单元3层0316室', false],
  ['not-building', '71栋3单元待核', '71栋3单元负一层0316室', true],
];

const failures = [];
const entry = room => ({ kind: 'fixture', recipient: 'Test', project: 'Example', room });

function matches(left, right) {
  try {
    checkSnapshot(entry(left), entry(right));
    return true;
  } catch (error) {
    if (!/首次归档/.test(error.message)) throw error;
    return false;
  }
}

for (const [id, a, b, expected] of pairs) {
  for (const [left, right] of [[a, b], [b, a]]) {
    if (matches(left, right) !== expected) {
      failures.push({ id, left, right, problem: expected ? 'false rejection' : 'false match' });
    }
  }
}
console.log(JSON.stringify({ comparisons: pairs.length * 2, failures }, null, 2));
if (failures.length) process.exitCode = 1;

// Run the actual pack, parse, restore and unpack functions. Only the storage
// requests and DOM notifications are simulated. Browser durability, locking and
// native startup still need the hosted editor checks.
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const docs = require(path.join(source, 'src/project.js'));
const letter = require(path.join(source, 'src/letter.js'));

function memoryArchive() {
  const code = name => fs.readFileSync(path.join(source, 'src', name + '.js'), 'utf8');
  const { filing, archivePack } = vm.runInNewContext(
    [code('filing'), code('archive-pack'), '({filing, archivePack})'].join('\n;\n'), {
      Blob, TextDecoder, crypto: webcrypto, dispatchRules: rules, projectDocs: docs,
      validDraft: letter.validateDraft, IDBKeyRange: { bound: ([id]) => id },
      document: { dispatchEvent() {} }, CustomEvent: class {}
    });
  // Single-event records only. Log every write, even if a later check throws.
  const rows = new Map(), log = new Map(), payload = new Map(), writes = [];
  const db = { rows, log, payload };
  filing.read = async (table, key) => db[table].get(key);
  filing.transaction = async (tables, run, mode = 'readonly') => {
    let result;
    const store = table => {
      assert.ok(tables.includes(table));
      const map = db[table];
      function write(value, key = value.id || value.item) {
        assert.equal(mode, 'readwrite');
        writes.push(table);
        map.set(key, value);
      }
      return {
        get: key => map.get(key),
        getKey: key => map.has(key) ? key : undefined,
        getAll: id => map.has(id) ? [map.get(id)] : [],
        add(value, key = value.item) { assert.ok(!map.has(key)); write(value, key); },
        put: write
      };
    };
    run(store, (value, next) => next(value), value => { result = value; });
    return result;
  };
  async function storeBlob(blob) {
    const key = await filing.digest(blob);
    payload.set(key, blob);
    return key;
  }
  async function seed(doc, changes = {}) {
    const id = (rows.size + 1).toString(16).padStart(32, '0');
    const stamp = Date.UTC(2025, 0, 1);
    const output = new Blob(['合成记录'], { type: 'text/plain;charset=utf-8' });
    const { raw, pictures } = filing.snapshot(doc);
    const photos = [];
    for (const url of pictures) {
      const bytes = Buffer.from(url.split(',')[1], 'base64');
      photos.push(await storeBlob(new Blob([bytes], { type: 'image/png' })));
    }
    const row = {
      ...rules.extract(doc), id, family: id, stamp, created: '2025-01-01T00:00',
      output: '文字', mode: 'copied', version: 1, events: 0, name: '合成.txt',
      bytes: output.size, sha: await storeBlob(output), photos,
      draft: await storeBlob(new Blob([raw], { type: 'application/json' })), ...changes
    };
    rows.set(id, row);
    log.set(id, { item: id, step: 0, at: stamp, original: row });
    return id;
  }
  async function reopen(id) {
    const row = rows.get(id);
    const urls = await Promise.all(row.photos.map(async key => {
      const blob = payload.get(key);
      assert.equal(await filing.digest(blob), key);
      return 'data:' + blob.type + ';base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
    }));
    const raw = payload.get(row.draft);
    assert.equal(await filing.digest(raw), row.draft);
    return filing.unpack(await raw.text(), urls, log.get(id).original);
  }
  return { archivePack, rows, log, payload, writes, seed, reopen };
}

function notice() {
  const doc = docs.blank('整改通知书');
  doc.issuer = '示例中心';
  doc.title = '合成整改记录';
  doc.rect.room = '61栋02单元负二层0108室';
  return doc;
}

async function rejectBeforeWrite(doc, changes) {
  const src = memoryArchive(), dst = memoryArchive();
  // The second registration reuses the first payload. A cache hit must not
  // skip validation or cause the valid row to be restored on its own.
  const ids = [await src.seed(doc), await src.seed(doc, changes)];
  const [first, second] = ids.map(id => src.rows.get(id));
  assert.equal(first.draft, second.draft);
  for (const [field, value] of Object.entries(changes)) {
    assert.notEqual(first[field], value);
    assert.equal(second[field], value);
  }
  const { file } = await src.archivePack.pack(ids);
  // Exercise restore if preview unexpectedly accepts a mixed archive. A
  // rejected write and an actual misfile should have distinct diagnostics.
  const plan = await dst.archivePack.parse(file).catch(error => {
    assert.match(error.message, /首次归档/);
    return null;
  });
  if (plan) {
    await plan.restore();
    assert.fail('Preview accepted a mismatched pair; restored rows: ' + dst.rows.size);
  }
  assert.deepEqual(dst.writes, []);
  assert.equal(dst.rows.size + dst.log.size + dst.payload.size, 0);
}

test('no restore when a known unit differs despite pending room', () =>
  rejectBeforeWrite(notice(), { room: '61栋03单元待核', project: '待核' }));
test('no restore when the floor sign differs despite pending unit', () =>
  rejectBeforeWrite(notice(), { room: '61栋待核单元二层0108室' }));
test('no restore when a pending address masks a different project', () => {
  const doc = docs.blank('约谈记录表');
  doc.sheet.project = '合成甲组';
  doc.sheet.target = '测试组';
  return rejectBeforeWrite(doc, { project: '合成乙组', room: '待核' });
});
test('compatible incomplete registration keeps both original and editable values', async () => {
  const src = memoryArchive(), dst = memoryArchive(), doc = notice();
  const recorded = '61栋待核单元－２层0108室';
  const id = await src.seed(doc, { room: recorded });
  const { file } = await src.archivePack.pack([id]);
  const plan = await dst.archivePack.parse(file);
  assert.deepEqual(dst.writes, []);
  assert.equal((await plan.restore()).added, 1);
  assert.equal(dst.rows.get(id).room, recorded);
  assert.equal(dst.log.get(id).original.room, recorded);
  assert.equal((await dst.reopen(id)).rect.room, doc.rect.room);
});

// Five distinct, generated grayscale pixels. No customer images or files.
function picture(shade) {
  const { deflateSync } = require('node:zlib');
  const uint32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
  function chunk(name, data) {
    const bytes = Buffer.concat([Buffer.from(name), data]);
    let crc = -1;
    for (const byte of bytes) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return Buffer.concat([uint32(data.length), bytes, uint32(~crc)]);
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([uint32(1), uint32(1), Buffer.from([8, 0, 0, 0, 0])])),
    chunk('IDAT', deflateSync(Buffer.from([0, shade]))), chunk('IEND', Buffer.alloc(0))
  ]);
  return { w: 1, h: 1, url: 'data:image/png;base64,' + png.toString('base64') };
}

test('legacy four-photo draft survives a reordered revision and a second restore', async () => {
  const old = {
    ...letter.defaults(), version: 1, sync: true, level: '普通', embed: false,
    to: '示例接收组', org: '示例工作组', branch: '', stem: 'TEST',
    subject: '四图复核', body: '合成原稿', date: '2025-01-01', signDate: '2025-01-01',
    blocks: [1, 2, 3, 4].map(n => ({
      kind: 'photo', trade: '', drawing: '', place: '', problem: '', advice: '',
      caption: '图注' + n, pics: [picture(40 * n)]
    }))
  };
  delete old.numberYear;
  delete old.numberMonth;
  delete old.footerMode;
  const revised = structuredClone(old);
  revised.body = '合成修改稿';
  [revised.blocks[0], revised.blocks[2]] = [revised.blocks[2], revised.blocks[0]];
  revised.blocks[3].pics = [picture(200)];
  revised.blocks[3].caption = '替换图注';
  const src = memoryArchive(), dst = memoryArchive();
  const a = await src.seed(old), b = await src.seed(revised, { family: a, version: 2 });
  assert.equal(src.rows.get(b).family, a);
  assert.equal(src.rows.get(b).version, 2);
  const { file } = await src.archivePack.pack([a, b]);
  assert.equal((await (await dst.archivePack.parse(file)).restore()).added, 2);
  const again = (await dst.archivePack.pack([b, a])).file;
  const before = dst.writes.length;
  assert.equal((await (await dst.archivePack.parse(again)).restore()).duplicate, 2);
  assert.equal(dst.writes.length, before);
  const stored = [...dst.payload.values()].filter(blob => blob.type === 'image/png');
  assert.equal(stored.length, 5);
  for (const [id, expected] of [[a, old], [b, revised], [a, old]]) {
    const doc = await dst.reopen(id);
    assert.equal(doc.body, expected.body);
    assert.equal(doc.footerMode, 'standard');
    assert.equal(doc.numberYear, '');
    assert.equal(doc.numberMonth, '');
    // Compare ordered captions, image dimensions and the complete data URLs.
    assert.deepEqual(JSON.parse(JSON.stringify(doc.blocks)), expected.blocks);
  }
});
