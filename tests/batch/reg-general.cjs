'use strict';
// By default, export just one synthetic bilingual letter. Additional examples
// and both notice modes are reserved for a hosted Linux run.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const hosted = process.argv.includes('--hosted');
if (hosted) {
  assert.equal(process.platform, 'linux');
  require('../hosted-only.cjs');
}
const locale = require('../../src/locale'), business = require('../../src/locale/document.js');
const env = vm.createContext({
  Blob, letterGB:require('../../src/regions/en-GB/letters.js'), letterEnSG:require('../../src/regions/en-SG'),
  letterUS:require('../../src/regions/en-US'), letterZhTW:require('../../src/regions/zh-TW'),
  hkLetter:require('../../src/hk-correspondence'), regionalMO:require('../../regions/mo/macau.js')
});
const read = file => fs.readFileSync(path.resolve(__dirname, '../../src', file), 'utf8');
// Match the private function scope in the regional host, without a DOM or a bundle change.
const {regionalCatalog,batchGeneralRules} = vm.runInContext(
  "(function createRegionalEditor(){'use strict';\n"+read('region-host/catalog.js')+'\n'+
  read('batch/reg-general.js')+'\nreturn {regionalCatalog,batchGeneralRules};})()', env);
const catalog = regionalCatalog({locale,business,platform:'Linux',available:()=>false});
const specFor = kind => catalog.templates.get(business.format+'/'+kind);
const prefs = Object.freeze({ui:'en-US',document:'zh-Hans-CN',region:'CN',paper:'A4'});
const parts = ['title','to','body','closing','sender'];

function rules(spec,p) {
  const r = batchGeneralRules(spec,p);
  assert.equal(r.number,'');
  assert.deepEqual([...r.required].sort(),['date','document','pageBreak','paper','region']);
  assert.deepEqual(Object.keys(r.example).sort(),[...spec.keys].sort());
  assert.equal(r.example.document,p.document);
  assert.equal(r.example.region,p.region);
  assert.equal(r.example.paper,p.paper);
  assert.equal(r.example.date,'2024-02-29');
  for (const f of spec.fields) {
    assert.equal(typeof r.example[f.key],'string');
    if (f.options) assert.ok(Object.hasOwn(f.options,r.example[f.key]),f.key);
  }
  return r;
}

async function verify(spec,r,v) {
  Object.freeze(v);
  r.validate(v);
  const plan = spec.plan(v);
  assert.equal(plan.issues.length,0);
  assert.equal(plan.sections.length,v.secondary ? 2 : 1);
  const reopened = catalog.open(catalog.save(spec,v));
  assert.equal(reopened.spec,spec);
  assert.deepEqual({...reopened.values},{...v});
  const probes = [...r.probes(v)];
  const expected = v.number ? [v.number] : [];
  for (const part of v.secondary ? ['first','second'] : ['first']) {
    for (const key of parts) expected.push(...v[part+'.'+key].split('\n').filter(s=>s.trim()));
  }
  assert.deepEqual(probes,expected);
  assert.ok(probes.length>=2);
  const blob = await spec.word(reopened.values);
  const raw = Buffer.from(await blob.arrayBuffer());
  const lines = JSON.parse(execFileSync(process.env.PYTHON||'python3',['-I','-S','-c',`
from io import BytesIO
import json, sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile
with ZipFile(BytesIO(sys.stdin.buffer.read())) as z:
    doc=ET.fromstring(z.read("word/document.xml"))
w="{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
print(json.dumps(["".join(t.text or "" for t in p.iter(w+"t")) for p in doc.find(w+"body").iter(w+"p")]))
`],{input:raw,encoding:'utf8'}));
  for (const probe of probes) assert.ok(lines.some(s=>s.includes(probe)),probe);
  assert.deepEqual(lines.filter(Boolean),plan.sections.flatMap(s=>s.items.map(p=>p.text)).filter(Boolean));
  console.log('PASS', spec.id, v.document, v.secondary||'single', probes.length+' probes',raw.length+' bytes');
  return raw;
}

async function run() {
  const letter = specFor('函'), r = rules(letter,prefs), v = r.example;
  assert.ok(v.secondary);
  const raw = await verify(letter,r,v);
  if (!hosted && process.argv[2]) fs.writeFileSync(process.argv[2],raw,{flag:'wx'});
  assert.throws(()=>r.validate({...v,secondary:''}),/单语/);
  assert.throws(()=>r.validate({...v,secondary:v.document}),/不能与主语言/);
  assert.throws(()=>r.validate({...v,'second.to':'\u200b'}),/第二语言.*收文/);
  assert.throws(()=>r.validate({...v,'second.body':''}),/第二语言.*正文/);
  assert.throws(()=>r.validate({...v,'first.sender':''}),/主语言.*署名/);
  if (!hosted) return;
  const emptySecond = Object.fromEntries(parts.map(k=>['second.'+k,'']));
  const mono = {...v,...emptySecond,secondary:'',number:'EXAMPLE-REF-0007'};
  await verify(letter,r,mono);
  assert.throws(()=>r.validate({...mono,'second.closing':' '}),/单语/);
  assert.throws(()=>r.validate({...mono,'first.to':''}),/主语言.*收文/);
  assert.throws(()=>r.validate({...mono,date:'2025-02-29'}),/日期/);
  const notice = specFor('通知'), n = rules(notice,prefs);
  assert.equal(n.example.secondary,'');
  for (const k of Object.keys(emptySecond)) assert.equal(n.example[k],'');
  await verify(notice,n,n.example);
  const other = rules(notice,{...prefs,document:'en-GB',region:'GB'}).example;
  const bilingual = {...n.example,secondary:other.document,pageBreak:'on',
    ...Object.fromEntries(parts.map(k=>['second.'+k,other['first.'+k]]))};
  assert.equal(bilingual['first.to']+bilingual['second.to'],'');
  await verify(notice,n,bilingual);
  assert.throws(()=>n.validate({...bilingual,'second.title':''}),/第二语言.*标题/);
  assert.throws(()=>n.validate({...bilingual,'second.sender':''}),/第二语言.*署名/);
  assert.equal(batchGeneralRules({group:'HK'},prefs),null);
}
run().catch(e=>{console.error(e);process.exitCode=1});
