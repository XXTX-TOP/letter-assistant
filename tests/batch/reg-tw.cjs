// One fictional letter, one in-memory DOCX. No browser, Office or external packages.
;(() => {
  'use strict';
  const assert = require('node:assert/strict');
  const {readFileSync} = require('node:fs');
  const {compileFunction} = require('node:vm');
  const {execFileSync} = require('node:child_process');
  const locale = require('../../src/locale/index.js');
  const models = {
    letterGB:require('../../src/regions/en-GB/letters.js'),
    letterEnSG:require('../../src/regions/en-SG'),
    letterUS:require('../../src/regions/en-US'),
    hkLetter:require('../../src/hk-correspondence'),
    letterZhTW:require('../../src/regions/zh-TW'),
    regionalMO:require('../../regions/mo/macau.js')
  };
  // Use the same private scope and order as the host, without mounting its UI.
  const source = path => readFileSync(require.resolve('../../src/' + path), 'utf8');
  const load = compileFunction([
    "'use strict';", source('region-host/catalog.js'), source('batch/reg-tw.js'),
    'return {regionalCatalog, batchTwRules};'
  ].join('\n'), Object.keys(models));
  const {regionalCatalog, batchTwRules} = load(...Object.values(models));
  const catalog = regionalCatalog({locale, business:require('../../src/locale/document.js'),
    platform:process.platform, available:() => false});
  const spec = catalog.templates.get('tw-letter');
  const prefs = locale.resolve({ui:'zh-CN', document:'zh-TW', region:'TW', paper:'A4'});

  async function check() {
    assert.equal(spec.group, 'TW');
    const rules = batchTwRules(spec, prefs);
    const v = Object.freeze(rules.example);
    assert.deepEqual(Object.keys(v).sort(), [...spec.keys].sort());
    for (const f of spec.fields) {
      assert.equal(typeof v[f.key], 'string', f.key);
      if (f.options) assert.ok(Object.hasOwn(f.options, v[f.key]), f.key);
    }
    assert.deepEqual(spec.fields.filter(f => f.required).map(f => f.key),
      ['issuer','recipient','date','number','subject']);
    assert.deepEqual(rules.required, []);
    assert.equal(rules.number, 'number');
    assert.equal(v.signature, '');
    assert.equal(v.date, '2026-12-21');
    rules.validate(v);
    assert.throws(() => rules.validate({...v, number:''}), /發文字號/);
    assert.throws(() => rules.validate({...v, number:'待核'}), /發文字號/);
    assert.throws(() => rules.validate({...v, date:'1911-12-31'}), /1912/);
    assert.throws(() => rules.validate({...v, approval:'測試'}), /欄位/);
    const plan = spec.plan(v);
    assert.equal(plan.template, spec.id);
    const reopened = catalog.open(catalog.save(spec, v));
    assert.equal(reopened.spec, spec);
    assert.deepEqual(reopened.values, v);
    const probes = rules.probes(reopened.values);
    for (const key of ['issuer','recipient','number','subject','explanation','actions','attachments','copies'])
      for (const line of v[key].split('\n')) assert.ok(probes.includes(line), key);
    for (const key of ['date','fileNo','retention','speed']) assert.ok(!probes.includes(v[key]), key);
    assert.ok(probes.every(s => s && !/[\r\n]/u.test(s)));

    // Compare actual Word text, not the plan. Header content cannot satisfy a body probe.
    const blob = await spec.word(reopened.values);
    const [body, header] = JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-IB','-c',String.raw`
import io, json, sys, zipfile, xml.etree.ElementTree as ET
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
    def text(part):
        root = ET.fromstring(z.read('word/' + part + '.xml'))
        return ''.join(t.text or '' for t in root.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t'))
    print(json.dumps([text('document'), text('header2')]))
`], {input:Buffer.from(await blob.arrayBuffer()), encoding:'utf8'}));
    for (const s of probes) assert.ok(body.includes(s), s);
    assert.ok(body.includes('發文字號：' + v.number));
    assert.ok(body.includes('發文日期：中華民國115年12月21日'));
    assert.ok(header.includes(v.fileNo) && header.includes(v.retention));

    // Probe-only variations. Draft-only fields and generated labels must not cause false misses.
    const paper = {...v, postcode:'000001', destination:'虛構收件地址', signature:'紙本測試欄',
      number:'測試字第000013號', attachments:'附件1：1.5公尺圖\n２． 點位表'};
    rules.validate(Object.freeze(paper));
    const printed = rules.probes(paper);
    const electronic = rules.probes({...paper, channel:'電子發文函'});
    for (const key of ['postcode','destination','signature']) {
      assert.ok(printed.includes(paper[key]));
      assert.ok(!electronic.includes(paper[key]));
    }
    for (const s of [paper.number,'1.5公尺圖','點位表']) assert.ok(electronic.includes(s), s);
    console.log('PASS tw-letter · %d fields · %d Word body probes · draft and ROC date', spec.keys.length, probes.length);
  }
  check().catch(e => {console.error(e); process.exitCode = 1;});
})();
