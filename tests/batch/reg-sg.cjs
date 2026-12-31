'use strict';
;(() => {
  const assert = require('node:assert/strict');
  const one = process.argv[2] === '--one';
  if (!one) {
    assert.equal(process.platform, 'linux', 'Full check requires GitHub-hosted Linux');
    require('../hosted-only.cjs');
  }

  const {readFileSync} = require('node:fs');
  const {resolve} = require('node:path');
  const {execFileSync} = require('node:child_process');
  const vm = require('node:vm');
  const read = file => readFileSync(resolve(__dirname, '../..', file), 'utf8');
  // Exercise the actual regional models in their private scope, without the UI.
  const {regionalCatalog, batchSgRules} = vm.runInNewContext([
    '(function(module) { "use strict";',
    read('src/hk-correspondence/index.js'), read('src/regions/zh-TW/index.js'),
    read('src/regions/zh-TW/ui.js'), read('src/regions/en-GB/letters.js'),
    read('src/regions/en-SG/index.js'), read('src/regions/en-US/index.js'),
    'const regionalMO = (() => { const globalThis = Object.create(null);',
    read('regions/mo/macau.js'), read('regions/mo/word.js'),
    'return globalThis.LetterMacau; })();',
    read('src/region-host/catalog.js'), read('src/batch/reg-sg.js'),
    'return {regionalCatalog, batchSgRules}; })();'
  ].join('\n'), {Blob, TextEncoder, makeDocx:require('../../src/docx.js')});
  const catalog = regionalCatalog({
    locale:{supported:[]}, business:{kinds:[]}, platform:'linux',
    available:face => face === 'Liberation Sans'
  });
  const prefs = Object.freeze({document:'en-SG', region:'SG', paper:'A4'});
  const specs = [...catalog.templates.values()].filter(t => t.group === 'SG');
  assert.deepEqual(specs.map(t => t.id).sort(), ['certificate','letter','notification']);

  async function paragraphs(blob) {
    const code = [
      'import io,json,sys,zipfile,xml.etree.ElementTree as ET',
      'with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:',
      '    body = ET.fromstring(z.read("word/document.xml")).find("{*}body")',
      '    print(json.dumps(["".join(t.text or "" for t in p.findall("./{*}r/{*}t")) for p in body.findall("{*}p")]))'
    ].join('\n');
    return JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-IB','-c',code],
      {input:Buffer.from(await blob.arrayBuffer()), encoding:'utf8'}));
  }

  async function check(spec) {
    const rules = batchSgRules(spec, prefs);
    const v = Object.freeze(rules.example);
    assert.deepEqual(Object.keys(v), [...spec.keys]);
    assert.ok(Object.values(v).every(x => typeof x === 'string'));
    assert.equal(v.face, 'Liberation Sans');
    assert.equal(rules.number, '');
    assert.deepEqual([...rules.required], ['face']);
    rules.validate(v);
    const reopened = catalog.open(catalog.save(spec, v));
    assert.equal(reopened.spec, spec);
    assert.deepEqual({...reopened.values}, {...v});
    const plan = spec.plan(reopened.values);
    assert.deepEqual(Object.keys(plan.errors), []);
    const lines = await paragraphs(await spec.word(reopened.values));
    assert.deepEqual(lines, Array.from(plan.blocks, b => b.text));
    const probes = rules.probes(v);
    assert.ok(probes.length >= 2);
    for (const s of probes) assert.ok(s && lines.some(line => line.includes(s)), s);
    for (const f of spec.fields) {
      if (f.type === 'date' || f.key === 'face') assert.ok(!probes.includes(v[f.key]));
      else for (const s of v[f.key].split('\n')) if (s) assert.ok(probes.includes(s), f.key);
    }
    if (spec.id === 'letter') assert.ok(lines.includes('Singapore 012345'));
    console.log('SG', spec.id, 'fields', spec.keys.length, 'DOCX paragraphs', lines.length,
      'probes', probes.length, 'draft + DOCX OK');

    if (one) return;
    assert.throws(() => rules.validate({...v, face:''}), /字体/);
    assert.throws(() => rules.validate({...v, issued:'2027-02-29'}), /日期/);
    const blank = {...v};
    for (const f of spec.fields) {
      if (f.required) assert.throws(() => rules.validate({...v, [f.key]:''}));
      else if (f.key !== 'face') blank[f.key] = '';
    }
    rules.validate(blank);
    assert.ok(!rules.probes(blank).includes(''));
    if (spec.id === 'letter') {
      assert.throws(() => rules.validate({...v, postcode:'12345'}), /邮编/);
      assert.ok(rules.probes({...v, body:'Draft A\n\nDraft B'}).includes('Draft B'));
    } else if (spec.id === 'certificate') {
      assert.throws(() => rules.validate({...v, event:'2027-02-05'}), /晚于/);
      rules.validate({...v, event:v.issued});
    } else {
      assert.ok(rules.probes({...v, when:'During opening hours'}).includes('During opening hours'));
    }
  }
  (async () => {
    if (one) return check(catalog.templates.get('letter'));
    assert.equal(batchSgRules({group:'GB', id:'letter'}, prefs), null);
    for (const spec of specs) await check(spec);
  })().catch(error => { console.error(error); process.exitCode = 1; });
})();
