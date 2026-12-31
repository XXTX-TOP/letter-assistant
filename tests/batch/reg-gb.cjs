'use strict';
// Offline, one example per invocation. Pass reply, notice or decision.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {inflateRawSync} = require('node:zlib');
const read = file => fs.readFileSync(path.join(__dirname, '../../src', file), 'utf8');
const {regionalCatalog, batchGbRules} = vm.runInNewContext(
  '(function(){ "use strict";\n'+read('region-host/catalog.js')+'\n'+read('batch/reg-gb.js')+
  '\nreturn {regionalCatalog, batchGbRules}; })()', {
    Blob, makeDocx:require('../../src/docx.js'), letterGB:require('../../src/regions/en-GB/letters.js'),
    letterEnSG:require('../../src/regions/en-SG'), letterUS:require('../../src/regions/en-US'),
    letterZhTW:require('../../src/regions/zh-TW'), hkLetter:require('../../src/hk-correspondence'),
    regionalMO:require('../../regions/mo/macau.js')
  });
const catalog = regionalCatalog({
  locale:require('../../src/locale'), business:require('../../src/locale/document.js'),
  platform:'linux', available:face => face === 'Liberation Sans'
});
const prefs = Object.freeze({ui:'zh-Hans-CN',document:'en-GB',region:'GB',paper:'A4'});

// Read the actual output from makeDocx.packParts, not the preview or input object.
function bodyText(buf) {
  for (let pos=0; buf.readUInt32LE(pos)===0x04034b50;) {
    const method=buf.readUInt16LE(pos+8), size=buf.readUInt32LE(pos+18);
    const nameEnd=pos+30+buf.readUInt16LE(pos+26), start=nameEnd+buf.readUInt16LE(pos+28);
    if (buf.toString('utf8',pos+30,nameEnd)==='word/document.xml') {
      const bytes=buf.subarray(start,start+size);
      assert.ok(method===0 || method===8);
      const xml=(method===8 ? inflateRawSync(bytes) : bytes).toString();
      return Array.from(xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g), m =>
        m[1].replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&'));
    }
    pos=start+size;
  }
  assert.fail('Missing DOCX document part');
}

async function check(id) {
  const spec=catalog.templates.get(id);
  assert.equal(spec.group,'GB');
  const rule=batchGbRules(spec,prefs);
  const v=Object.freeze(rule.example);
  assert.deepEqual(Object.keys(v),Array.from(spec.keys));
  assert.ok(spec.fields.every(f => f.required && typeof v[f.key]==='string' && v[f.key].trim()));
  assert.equal(rule.required.length,0);
  assert.equal(rule.number,'');
  assert.throws(()=>rule.validate({...v,name:'Dear Resident'}), /Dear/);
  assert.throws(()=>rule.validate({...v,reference:'Please quote TEST'}), /Please quote/);
  assert.throws(()=>rule.validate({...v,date:'2027-02-29'}), /date/i);
  if (id==='decision') assert.throws(()=>rule.validate({...v,review:' '}), /Complete/);
  else assert.ok(!Object.hasOwn(v,'review'));
  rule.validate(v);
  const restored=catalog.open(catalog.save(spec,v));
  assert.equal(restored.spec,spec);
  assert.deepEqual({...restored.values},{...v});
  const doc=bodyText(Buffer.from(await (await spec.word(restored.values)).arrayBuffer()));
  assert.deepEqual(doc,Array.from(spec.plan(v).blocks,b=>b.text));
  const probes=Array.from(rule.probes(v));
  assert.ok(!probes.includes(v.date));
  for (const s of probes) assert.ok(s.trim() && doc.some(line=>line.includes(s)),s);
  for (const k of spec.keys.filter(k=>k!=='date')) {
    const text=['town','postcode'].includes(k) ? v[k].toUpperCase() : v[k];
    for (const line of text.split('\n')) assert.ok(probes.includes(line),k);
  }
  assert.ok(doc.includes('8 March 2027'));
  assert.ok(doc.includes('Please quote '+v.reference+' when you contact us.'));
  assert.ok(doc.includes('Dear '+v.name));
  console.log('PASS GB',id,spec.keys.length,'fields,',doc.length,'Word paragraphs,',probes.length,'probes');
}
check(process.argv[2]||'decision').catch(e=>{console.error(e);process.exitCode=1});
