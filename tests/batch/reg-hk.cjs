// One fictitious letter in the two catalogue orientations. No host, fonts or network.
;(()=>{
  'use strict';
  const assert = require('node:assert/strict');
  const {readFileSync} = require('node:fs');
  const {runInNewContext} = require('node:vm');
  const {inflateRawSync} = require('node:zlib');
  const makeDocx = require('../../src/docx');
  const hkLetter = require('../../src/hk-correspondence');
  const read = path => readFileSync(require.resolve('../../src/'+path),'utf8');
  const {regionalCatalog,batchHkRules} = runInNewContext([
    "(function(){'use strict';",read('region-host/catalog.js'),read('batch/reg-hk.js'),
    'return {regionalCatalog,batchHkRules};})()'
  ].join('\n'), {
    Blob,makeDocx,hkLetter,writeProject:require('../../src/project-docx'),
    letterGB:require('../../src/regions/en-GB/letters'),letterEnSG:require('../../src/regions/en-SG'),
    letterUS:require('../../src/regions/en-US'),letterZhTW:require('../../src/regions/zh-TW'),
    regionalMO:require('../../regions/mo/macau')
  });
  const catalog = regionalCatalog({locale:require('../../src/locale'),
    business:require('../../src/locale/document'),platform:'linux',available:()=>true});
  const prefs = {document:'zh-Hant-HK',region:'HK',paper:'A4'};

  // Inspect only the in-memory DOCX produced here, as in the other batch smoke tests.
  async function unpack(blob) {
    const b = Buffer.from(await blob.arrayBuffer()), parts = new Map();
    for (let p=0; b.readUInt32LE(p)===0x04034b50;) {
      const at=p+30, end=at+b.readUInt16LE(p+26), start=end+b.readUInt16LE(p+28);
      const next=start+b.readUInt32LE(p+18), raw=b.subarray(start,next);
      const data=b.readUInt16LE(p+8)===8 ? inflateRawSync(raw) : raw;
      assert.equal((~makeDocx.crc(data))>>>0,b.readUInt32LE(p+14));
      parts.set(b.toString('utf8',at,end),data.toString('utf8'));
      p=next;
    }
    return parts;
  }

  async function check() {
    assert.equal(batchHkRules({group:'GB'},prefs),null);
    assert.throws(()=>batchHkRules({group:'HK',id:'HK/official-stationery'},prefs),/徽號/);
    for (const id of [hkLetter.id,hkLetter.verticalId]) {
      const vertical = id === hkLetter.verticalId, spec = catalog.templates.get(id);
      const rules = batchHkRules(spec,prefs), {example,validate,probes} = rules;
      assert.deepEqual(Object.keys(example),Array.from(spec.keys));
      assert.equal(rules.number,'');
      assert.ok(!rules.required.some(k=>['recipient','organisation','address','position'].includes(k)));
      assert.equal(rules.required.includes('reference'),vertical);
      validate(Object.freeze(example));
      const {spec:reopened,values} = catalog.open(catalog.save(spec,example));
      assert.equal(reopened,spec);
      assert.deepEqual({...values},{...example});
      assert.equal(spec.plan(values).vertical,vertical);
      assert.throws(()=>validate({...example,asset:'test'}),/徽號/);
      assert.throws(()=>validate({...example,reference:'',reply:'DEMO/IN/7'}),/本函檔號/);
      assert.throws(()=>validate({...example,scene:'joint',organisation:''}),/聯署/);
      validate({...example,scene:'internal',organisation:'',position:'示例職銜'});
      if (vertical) {
        assert.throws(()=>validate({...example,body:'1. '+example.body}),/段次/);
        assert.throws(()=>validate({...example,scene:'emailReply'}),/橫式/);
      } else {
        const mail = {...example,scene:'emailReply',recipient:'a@example.invalid',email:'b@example.invalid',
          reference:'',date:'',salute:'',organisation:''};
        validate(mail);
        assert.throws(()=>validate({...mail,reference:'DEMO/007'}),/本函檔號/);
      }
      const parts = await unpack(await spec.word(values)), doc = parts.get('word/document.xml');
      assert.ok(!Array.from(parts.keys()).some(name=>name.startsWith('word/media/')));
      assert.equal(doc.includes('<w:textDirection w:val="tbRl"/>'),vertical);
      const header = parts.get('word/header1.xml') || '';
      assert.equal(header.includes(values.reference),vertical);
      assert.equal(doc.includes(values.reference),!vertical);
      const text = Array.from(doc.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g),m=>m[1]).join('\n');
      const checks = probes(values);
      for (const key of [...values.body.split('\n'),values.organisation,values.signer]) assert.ok(checks.includes(key));
      assert.ok(!checks.includes(values.date));
      for (const s of checks) assert.ok(s && text.includes(s),s);
      console.log(id,checks.length,'body probes passed');
    }
  }
  check().catch(error=>{console.error(error);process.exitCode=1;});
})();
