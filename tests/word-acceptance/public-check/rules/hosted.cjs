'use strict';
// Full scenario matrix: hosted only. No workflow, scheduling or credentials here.
require('../../../hosted-only.cjs');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const {cases,review} = require('./cases');
const {inspect} = require('./index');

const sha = crypto.createHash('sha256').update(fs.readFileSync(require.resolve('./recordings.json'))).digest('hex');
assert.equal(sha,'46f9e83780a2713b8eb63d425c75b5ec3dcb740ad8c4d84eceb7a00e9ca47e82');
const original = JSON.stringify(require('./recordings.json'));
const markers = ['footer.parity','footer.size'];
const expected = {
  request:[['signer.missing','annex.marker','annex.marker','annex.inventory',...markers,'pages.unbound'],[]],
  joint:[[],['recipient.multiple','joint.number','joint.date','joint.order','joint.order']],
  seal:[['signature.split','seal.split'],['seal.position']],
  long:[['annex.inventory'],['annex.inventory','photo.image','photo.image','photo.caption']],
  date:[['annex.inventory'],['annex.inventory','original.changed','original.changed','original.package']],
  notice:[[...markers,'pages.alignment','pages.alignment','pages.keepNext'],[...markers,'pages.unbound']],
  one:[[],['number.break','date.break','original.changed','original.changed','original.package']],
  report:[['report.approval'],['request.multiple','request.multiple']]
};
assert.deepEqual(Object.keys(cases),Object.keys(expected));
for (const [key,pair] of Object.entries(expected)) {
  for (const [index,codes] of pair.entries()) {
    const {doc,result} = review(key,index===1);
    assert.deepEqual(result.issues.map(row=>row.code).sort(),codes.slice().sort(),key+' '+index);
    assert.equal(result.readOnly,true);
    assert.equal(JSON.stringify(require('./recordings.json')),original);
    if (index) assert.ok(['not-requested','simulated','unknown'].includes(result.evidence.source));
    if (key==='report') assert.ok(result.issues.every(row=>row.level==='manual'));
    if (!index && ['one','date'].includes(key)) {
      const count=key==='one'?1:2;
      assert.deepEqual([result.evidence.beforeCount,result.evidence.count],[count,count]);
      assert.equal(doc.comparison.unchangedParts,key==='one'?7:11);
      assert.equal(result.evidence.source,'word-pdf');
      doc.evidence.before.version='foreign';
      assert.ok(inspect(doc).issues.some(row=>row.code==='pages.previous'));
    }
    if (!index && key==='notice') {
      const row=result.issues.find(item=>item.code==='pages.keepNext');
      assert.deepEqual(row.location,{field:'body',paragraph:11,page:1});
    }
    if (!index && key==='long') {
      assert.deepEqual(doc.evidence.photos.map(p=>[p.image,p.caption]),[[2,2],[2,2],[3,3],[3,3]]);
      assert.equal(new Set(doc.photos.map(p=>p.sha256)).size,4);
    }
    console.log(JSON.stringify({case:key,variant:!!index,source:result.evidence.source,
      detectionMatchesExpected:true,inspectionStatus:result.status,counts:result.counts}));
  }
}
