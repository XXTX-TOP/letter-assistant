'use strict';
// Usage: node tests/integration/registration-boundaries.cjs <trusted source root>
// Only exercise the pure comparison. No storage reads or ledger mutations.
const assert = require('node:assert/strict');
const path = require('node:path');
const source = path.resolve(process.argv[2] || path.join(__dirname, '../..'));
const { checkSnapshot } = require(path.join(source, 'src/register.js'));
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
