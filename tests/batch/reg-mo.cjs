'use strict';
// One synthetic Ofício by default. All five templates only on hosted Linux.
const assert=require('node:assert/strict');
const hosted=process.argv.includes('--hosted');
if(hosted){
  assert.equal(process.platform,'linux');
  require('../hosted-only.cjs');
}
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {inflateRawSync}=require('node:zlib');
const makeDocx=require('../../src/docx.js');
const ctx=vm.createContext({Blob,makeDocx,
  hkLetter:require('../../src/hk-correspondence'),letterZhTW:require('../../src/regions/zh-TW'),
  letterGB:require('../../src/regions/en-GB/letters'),letterEnSG:require('../../src/regions/en-SG'),
  letterUS:require('../../src/regions/en-US'),
  regionalMO:{...require('../../regions/mo/macau'),parts:require('../../regions/mo/word')}});
const read=file=>fs.readFileSync(path.resolve(__dirname,'../../src',file),'utf8');
const {regionalCatalog,batchMoRules}=vm.runInContext(
  "(()=>{'use strict';\n"+read('region-host/catalog.js')+'\n'+read('batch/reg-mo.js')+
  '\nreturn {regionalCatalog,batchMoRules};})()',ctx);
const catalog=regionalCatalog({locale:require('../../src/locale'),business:require('../../src/locale/document'),
  platform:'linux',available:()=>false});

// Inspect only the local writer's in-memory Word package, including compressed XML.
async function runs(blob){
  const bytes=Buffer.from(await blob.arrayBuffer());
  for(let i=0;bytes.readUInt32LE(i)===0x04034b50;){
    const name=i+30,end=name+bytes.readUInt16LE(i+26),start=end+bytes.readUInt16LE(i+28);
    const next=start+bytes.readUInt32LE(i+18);
    if(bytes.toString('utf8',name,end)==='word/document.xml'){
      const raw=bytes.subarray(start,next),xml=bytes.readUInt16LE(i+8)===8?inflateRawSync(raw):raw;
      assert.equal((~makeDocx.crc(xml))>>>0,bytes.readUInt32LE(i+14));
      return Array.from(xml.toString().matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/gu),m=>
        m[1].replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&'));
    }
    i=next;
  }
  assert.fail('Missing word/document.xml');
}

async function check(spec){
  const letter=['oficio','carta'].includes(spec.id);
  const prefs={document:letter?'pt-MO':'zh-Hant-MO'};
  const rules=batchMoRules(spec,prefs),v=Object.freeze(rules.example);
  assert.deepEqual(Object.keys(v),Array.from(spec.keys));
  assert.deepEqual(Array.from(rules.required),['primary','faces']);
  assert.equal(rules.number,letter?'ref':'');
  assert.equal(v.primary,letter?'pt-MO':'zh-MO');
  assert.equal(v.faces,'linux');
  for(const f of spec.fields){
    assert.equal(typeof v[f.key],'string');
    if(f.required)assert.ok(v[f.key].trim(),f.key);
    if(f.options)assert.ok(Object.hasOwn(f.options,v[f.key]));
  }
  assert.equal(v.ref,'EX/007/26');
  assert.equal(v.printed,'2026-03');
  assert.equal(v.date,'2026-04-08');
  rules.validate(v);
  if(letter){
    rules.validate({...v,incoming:''});
    rules.validate({...v,received:''});
    rules.validate({...v,received:'',incoming:''});
  }
  assert.throws(()=>rules.validate({...v,'body.1':v['body.1']+'\nOutro.'}),/段数/);
  assert.throws(()=>rules.validate({...v,'body.0':'甲\n ','body.1':'A\nB'}),/第 2 段/);
  assert.throws(()=>rules.validate({...v,'subject.0':' '}),/subject\.0/);
  assert.throws(()=>rules.validate({...v,'body.1':'A\u2028B'}),/换行/);
  assert.throws(()=>rules.validate({...v,primary:'Português'}),/primary/);
  assert.throws(()=>catalog.save(spec,{...v,date:'2026-02-29'}));
  const restored=catalog.open(catalog.save(spec,v));
  assert.equal(restored.spec,spec);
  assert.deepEqual(restored.values,v);
  assert.equal(spec.plan(restored.values).locale,v.primary);
  const text=await runs(await spec.word(restored.values));
  const probes=rules.probes(v);
  assert.ok(probes.length>=4);
  for(const s of probes)assert.ok(s.trim()&&text.some(line=>line.includes(s)),s);
  const compact=s=>s.replace(/\s/gu,'');
  for(const key of ['subject.0','subject.1','body.0','body.1'])
    assert.ok(compact(probes.join('')).includes(compact(v[key])),key);
  assert.ok(text.some(line=>line.includes(v.ref)));
  console.log('PASS',spec.id,spec.keys.length,'fields,',probes.length,'Word checks, draft round trip');
}
(async()=>{
  const mo=Array.from(catalog.templates.values()).filter(t=>t.group==='MO');
  assert.deepEqual(mo.map(t=>t.id).sort(),['carta','informacao','oficio','parecer','proposta']);
  if(hosted)for(const spec of mo)await check(spec);
  else await check(catalog.templates.get('oficio'));
})().catch(e=>{console.error(e);process.exitCode=1});
