'use strict';
// Standalone structural check. Editorial neutrality still needs human review.
const assert = require('node:assert/strict');
const rows = require('../data/mac-office-actions.v1.json');
const verbs = new Set(), objects = new Set(), pairs = new Set();
const unsafe = /已落实|已经|确认|已完成|已通过|已办结|已销项|结论|承诺|保证|截止|限期|日期|姓名|电话|身份证|[零〇一二三四五六七八九十百千万亿两]+[年月日时分元]/u;
assert.ok(Array.isArray(rows) && rows.length === 100);
for (const row of rows) {
  assert.ok(Array.isArray(row) && row.length === 2);
  const [verb, list] = row;
  assert.ok(typeof verb === 'string' && /^[\u4e00-\u9fff]{2,6}$/u.test(verb) && !verbs.has(verb), verb);
  verbs.add(verb);
  assert.ok(Array.isArray(list) && list.length >= 3 && list.length <= 8, verb);
  for (const noun of list) {
    assert.ok(typeof noun === 'string' && /^[\u4e00-\u9fff]+$/u.test(noun) && !objects.has(noun), noun);
    const pair = verb + noun;
    assert.ok(!unsafe.test(pair) && !pairs.has(pair), pair);
    objects.add(noun);
    pairs.add(pair);
  }
}
assert.ok(pairs.size >= 400);
console.log(JSON.stringify({verbs: verbs.size, objects: objects.size, pairs: pairs.size}));
