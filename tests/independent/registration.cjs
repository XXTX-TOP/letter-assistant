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
  return { rules, hash };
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
  const { rules, hash } = readRules(root);
  const result = exercise(rules);
  console.log(JSON.stringify({ registerSha256: hash, ...result }, null, 2));
  if (result.failures.length) process.exitCode = 1;
}

module.exports = { exercise };
