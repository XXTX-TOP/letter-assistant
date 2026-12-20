'use strict';

// One synthetic archive, checked in both directions. Use a trusted source tree.
// Example: node tests/independent/registration.cjs /path/to/checkout
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function readRules(root) {
  const modulePath = path.join(root, 'src', 'register.js');
  const rules = require(modulePath);
  assert.equal(typeof rules.checkSnapshot, 'function', 'This build does not check archive snapshots');
  assert.equal(typeof rules.snapshotFacts, 'function', 'No saved-draft reader in this build');
  const hash = createHash('sha256').update(fs.readFileSync(modulePath)).digest('hex');
  const roomHash = createHash('sha256').update(fs.readFileSync(path.join(root, 'src', 'letter.js'))).digest('hex');
  return { rules, hash, roomHash };
}

function exercise(rules) {
  const first = Object.freeze({
    kind: '约谈记录表', project: '合成二期', recipient: '夜班乙组', room: '2栋2001室'
  });
  const fromForm = rules.snapshotFacts({
    kind: first.kind,
    sheet: { target: '－２层值班甲组', project: first.project, room: '2-2001' }
  }, true);
  assert.equal(fromForm.recipient, '－２层值班甲组');

  const cases = [
    ['floor-prefixed recipient', first, fromForm, false],
    ['floor-prefixed project', first, { ...first, project: '-2层增项工程' }, false],
    ['trailing hyphen', first, { ...first, recipient: '夜班甲组-' }, false],
    ['placeholder inside a name', first, { ...first, recipient: '甲班-待核-归档岗' }, false],
    ['missing project does not excuse recipient', first, { ...fromForm, project: '待核实' }, false],
    ['older entry without fields', first, { kind: first.kind }, true],
    ['whole placeholders', first, { ...first, project: '待确认', recipient: '——', room: '2栋待核' }, true],
    ['different room', first, { ...first, room: '2-2002' }, false],
    ['same room in short form', first, { ...first, room: '2-2001' }, true],
    ['normalized recipient', fromForm, { ...fromForm, recipient: '-2 层 值班甲组' }, true],
    ['normalized project', { ...first, project: 'Ｂ 组' }, { ...first, project: 'B组' }, true],
    ['letter recipient',
      rules.snapshotFacts({ org: '合成发方', to: '收件甲' }, false),
      rules.snapshotFacts({ org: '合成发方', to: '-2层收件乙' }, false), false]
  ];
  const roomFacts = room => ({ kind: '整改通知书', room, project: '合成工程' });
  const rooms = [
    ['８栋－２层１１２室', '8栋负二层-112', true],
    ['7栋2单元负一层118室', '7栋2单元1层118室', false],
    ['-2层113室', '2层113室', false],
    ['3栋待核单元2101室', '3-1-2102', false],
    ['8栋待确认', '8栋3单元203室', true],
    ['8栋3单元待核', '8栋2单元负二层108室', false],
    ['8栋3单元待核', '8栋3单元负二层108室', true],
    ['8栋3单元待核', '8栋2单元2层108室', false],
    ['8栋2单元负二层待核', '8栋1单元负二层108室', false]
  ];
  for (const [a, b, matches] of rooms) {
    cases.push([a + ' / ' + b, roomFacts(a), roomFacts(b), matches]);
  }
  // A missing field never authorizes a conflicting, known field. Exercise
  // the same extraction used by a restored project draft, in both directions.
  const address = { kind: '整改通知书', rect: { room: '61栋02单元负二层0108室' } };
  const facts = rules.snapshotFacts(address, true);
  assert.equal(facts.room, address.rect.room);
  const recorded = { ...facts, project: '示例甲' };
  for (const [label, room, ok] of [
    ['known unit despite unknown building', '待核栋03单元待核', false],
    ['unit without building', '03单元负二层待核', false],
    ['signed floor with unknown unit', '61栋待核单元２楼0108室', false],
    ['signed floor alias', '６１幢０２单元－２楼０１０８室', true],
    ['unknown room retains unit zeros', '61栋2单元负二层待核', false],
    ['unknown unit retains room zeros', '61栋待核单元负二层108室', false],
    ['matching known parts', '61栋待核单元负二层0108室', true],
  ]) cases.push([label, recorded, { ...facts, room }, ok]);
  cases.push(
    ['unknown room cannot excuse wrong project', { ...recorded, room: '待核' },
      { ...facts, project: '示例乙' }, false],
    ['known room with legacy project omitted', recorded, facts, true]
  );
  const failures = [];
  for (const [name, firstRow, draftFacts, matches] of cases) {
    for (const [original, draft, direction] of [
      [firstRow, draftFacts, 'forward'], [draftFacts, firstRow, 'reverse']
    ]) {
      const before = JSON.stringify([original, draft]);
      let accepted = true;
      try {
        rules.checkSnapshot(Object.freeze(original), Object.freeze(draft));
      } catch (error) {
        // A runtime or schema error is not evidence of a correctly rejected pair.
        assert.match(error.message, /首次归档/, name);
        accepted = false;
      }
      assert.equal(JSON.stringify([original, draft]), before, name + ' mutated its input');
      if (accepted !== matches) failures.push({ name, direction, accepted });
    }
  }
  return { pairs: cases.length, comparisons: cases.length * 2, failures };
}

if (require.main === module) {
  const root = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
  const { rules, hash, roomHash } = readRules(root);
  const result = exercise(rules);
  console.log(JSON.stringify({ registerSha256: hash, letterSha256: roomHash, ...result }, null, 2));
  if (result.failures.length) process.exitCode = 1;
}

module.exports = { exercise };
