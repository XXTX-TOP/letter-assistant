// --single checks one synthetic routing memo. All four run on hosted Linux only.
;(async()=>{
 'use strict';
 const assert=require('node:assert/strict');
 const single=process.argv.length===3&&process.argv[2]==='--single';
 if(!single){
  assert.equal(process.platform,'linux','Use GitHub-hosted Linux for the four US templates.');
  require('../hosted-only.cjs');
 }
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const {inflateRawSync}=require('node:zlib');
 const makeDocx=require('../../src/docx.js');
 const read=name=>fs.readFileSync(path.join(__dirname,'../../src',name),'utf8');
 // Match the private script scope, without starting the editor or a browser.
 const {catalog,rules}=vm.runInNewContext([
  '(function createRegionalEditor(){','"use strict";',
  read('regions/en-US/index.js'),read('region-host/catalog.js'),read('batch/reg-us.js'),
  'return {catalog:regionalCatalog({locale,business,platform:"linux",available:()=>false}),rules:batchUsRules};',
  '})()'
 ].join('\n'),{
  Blob,makeDocx,locale:require('../../src/locale/index.js'),business:require('../../src/locale/document.js'),
  letterGB:require('../../src/regions/en-GB/letters.js'),letterEnSG:require('../../src/regions/en-SG/index.js'),
  letterZhTW:require('../../src/regions/zh-TW/index.js'),hkLetter:require('../../src/hk-correspondence/index.js'),
  regionalMO:require('../../regions/mo/macau.js')
 });
 // Read the main part of the in-memory package produced by the project writer.
 async function bodyXML(blob){
  const bytes=Buffer.from(await blob.arrayBuffer());
  for(let p=0;bytes.readUInt32LE(p)===0x04034b50;){
   const name=p+30,end=name+bytes.readUInt16LE(p+26),start=end+bytes.readUInt16LE(p+28);
   const next=start+bytes.readUInt32LE(p+18);
   if(bytes.toString('utf8',name,end)==='word/document.xml'){
    const raw=bytes.subarray(start,next),data=bytes.readUInt16LE(p+8)===8?inflateRawSync(raw):raw;
    assert.equal((~makeDocx.crc(data))>>>0,bytes.readUInt32LE(p+14));
    return data.toString('utf8');
   }
   p=next;
  }
  assert.fail('Missing word/document.xml');
 }
 const ids=['block','state-letter','state-memo','fhwa-memo'];
 assert.deepEqual([...catalog.templates.values()].filter(s=>s.group==='US').map(s=>s.id).sort(),[...ids].sort());
 assert.equal(rules({group:'GB',id:'block'}),null);
 assert.equal(rules({group:'US',id:'unknown'}),null);
 for(const id of single?['fhwa-memo']:ids){
  const spec=catalog.templates.get(id);
  const r=rules(spec,{}),v=Object.freeze(r.example);
  assert.deepEqual(Object.keys(v),[...spec.keys]);
  assert.ok(Object.values(v).every(s=>typeof s==='string'));
  assert.deepEqual([...r.required],[]);
  assert.equal(r.number,'');
  assert.ok(r.help.trim());
  r.validate(v);
  assert.throws(()=>r.validate({...v,date:'2031-02-29'}),/日期/);
  assert.throws(()=>r.validate({...v,body:' \n '}),/必填/);
  assert.throws(()=>r.validate({...v,body:'Test\trow'}),/控制符/);
  assert.throws(()=>r.validate({...v,body:7}),/文本/);
  assert.throws(()=>r.validate({...v,docNo:'0002'}),/字段/);
  if(id==='block')assert.throws(()=>r.validate({...v,date:''}),/必填/);
  for(const f of spec.fields){
   if(f.options)assert.throws(()=>r.validate({...v,[f.key]:'invalid'}),/选项/);
   if(!f.required)r.validate({...v,[f.key]:''});
  }
  const plan=spec.plan(v);
  assert.equal(plan.id,id);
  assert.deepEqual([...plan.rows].filter(row=>row.body).map(row=>row.text),v.body.split('\n'));
  const {spec:reopened,values}=catalog.open(catalog.save(spec,v));
  assert.equal(reopened,spec);
  assert.deepEqual({...values},{...v});
  const xml=await bodyXML(await reopened.word(values));
  assert.match(xml,/<w:pgSz w:w="12240" w:h="15840"/);
  assert.match(xml,/<w:lang w:val="en-US"/);
  const text=[...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map(([,s])=>
   s.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&'));
  const probes=[...r.probes(values)];
  assert.ok(probes.length>=2);
  for(const line of probes)assert.ok(text.some(s=>s.includes(line)),id+' missing '+line);
  for(const line of v.body.split('\n'))assert.ok(probes.includes(line));
  for(const k of ['date','spacing','font'])assert.ok(!probes.includes(v[k]));
  for(const k of ['routing','ref'])if(k in v){
   assert.match(v[k],/00\d/);
   assert.ok(probes.includes(v[k]));
   assert.ok(text.includes(v[k]));
  }
  assert.deepEqual([...r.probes({...v,body:'Fresh line\nSecond line'})].filter(s=>s.endsWith(' line')),['Fresh line','Second line']);
  console.log('PASS en-US',id,'plan/draft/DOCX',probes.length,'probes');
 }
})().catch(error=>{console.error(error);process.exitCode=1});
