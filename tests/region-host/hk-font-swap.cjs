// One in-memory round trip. No GUI, system fonts, documents or official assets.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const hk = require('../../src/hk-correspondence');
const draft = {...hk.blank(), font:'PingFang HK', latin:'Times New Roman',
  department:'示例組', reference:'TEST-001', address:'測試街', recipient:'例女士',
  salute:'例女士', body:'甲'.repeat(112), officeTitle:'示例主任', signer:'例文', date:'2026-12-30'};
const face = {family:draft.font, status:'loaded'};
const fonts = Object.assign(new Set([face]), {status:'loaded', ready:Promise.resolve()});
let measures = 0;
class Node {
  children = [];
  style = {setProperty(){}};
  append(n) { this.children.push(n); }
  replaceChildren() { this.children = []; }
  querySelectorAll() { return []; }
  getContext() {
    return {measureText() {
      measures++;
      const known = this.font.includes('"'+draft.latin+'"') ||
        (fonts.has(face) && this.font.includes('"'+draft.font+'"'));
      return {width:known ? 106 : 100};
    }};
  }
}
const context = {document:{fonts, createElement:()=>new Node()}};
vm.runInNewContext(fs.readFileSync(require.resolve('../../src/region-host/preview.js'),'utf8'),context);
function view() {
  const pages = new Node();
  const preview = context.regionalPreview(pages,{available:context.regionalFontProbe()});
  return d => {
    const m = hk.model(d,true);
    const {absent} = preview.show({group:'HK',paper:'A4'}, d, m);
    const [page] = pages.children;
    const content = m.vertical ? page.children.at(-1) : page;
    const texts = content.children.map(p=>p.textContent);
    assert.deepEqual(texts.slice(-3),[d.officeTitle,d.signer,'二零二六年十二月三十日']);
    assert(texts.includes(d.body));
    return Array.from(absent);
  };
}
const warm = view();
assert.deepEqual(warm(draft),[]);
const first = measures;
const edit = {...draft,body:draft.body.slice(0,-1)+'乙'};
assert.deepEqual(warm({...edit,standard:hk.verticalId,orientation:'vertical'}),[]);
assert.equal(measures,first,'unchanged faces should be cached across orientation changes');
// The face backing the selected family disappears. Count, status and ready stay identical.
fonts.delete(face);
fonts.add({family:'Other',status:'loaded'});
const hot = warm(edit), cold = view()(edit);
console.log(JSON.stringify({hot,cold,first}));
assert.deepEqual(cold,[draft.font]);
assert.deepEqual(hot,cold,'repeated output preflight must surface the same font warning as a fresh preview');
