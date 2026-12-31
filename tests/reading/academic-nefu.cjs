// One offline round trip using the real profile reader and exporter. No browser or paper.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=id=>fs.readFileSync(path.join(__dirname,'../../src/reading',id+'.js'),'utf8');
const data=value=>JSON.parse(JSON.stringify(value));
const host=vm.createContext({});
for(const name of ['academic-library','academic-supplement'])
 vm.runInContext(source(name),host,{filename:name+'.js'});
const prior={...host};
vm.runInContext(source('academic-nefu'),host,{filename:'academic-nefu.js'});
for(const [k,v] of Object.entries(prior))assert.equal(host[k],v);
assert.deepEqual(Object.keys(host).filter(k=>!Object.hasOwn(prior,k)),['letterAcademicNefu']);
const api=host.letterAcademicNefu;
assert.ok(Object.isFrozen(api));
assert.equal(api.get('unknown'),null);
const list=api.list(),mid='nefu-0502-academic-master-midterm-20250512',final='nefu-0502-academic-master-submission-20260106';
assert.deepEqual(data(list.map(x=>x.id)),[mid,final]);
const a=api.get(mid),b=api.get(final);
assert.equal(a.source.locator,'https://cfl.nefu.edu.cn/info/1115/6948.htm');
assert.equal(a.scope.year,'2025');
assert.match(a.scope.stage,/中期考核/);
assert.match(a.rows.body.scope,/综述.*不少于 3000 字/);
assert.deepEqual(Object.keys(a.rows),['body']);
assert.equal(b.source.locator,'https://gra.nefu.edu.cn/info/1127/2963.htm');
assert.equal(b.scope.year,'2026');
assert.match(b.rows.body.scope,/预答辩.*终稿.*存档.*检测.*报告/);
assert.match(b.rows.body.scope,/仅供修改/);
assert.match(b.rows.abstract.scope,/终稿及摘要/);
assert.match(b.rows.keywords.scope,/另核/);
assert.doesNotMatch(JSON.stringify(b),/3000|中期考核/);
assert.ok(list[1].manual.some(x=>x.scope.includes('隐名')));
assert.ok(list[1].context.some(x=>x.url.endsWith('/1115/9396.htm')&&x.purpose.includes('待核')));
// Expose only the pure prefix in memory, without editing or registering the shared panel.
const profiles=source('profiles'),end=profiles.indexOf(' function el(');
assert.ok(end>profiles.indexOf(' function readPersonal(')&&end>0);
const {readPersonal,output}=vm.runInContext(profiles.slice(0,end)+'return {readPersonal,output};})();',host);
for(const item of list){
 const raw=api.get(item.id);
 assert.equal(raw.scope.major,'外国语言文学（0502）');
 assert.equal(raw.scope.degree,'学术硕士');
 assert.equal(raw.verification,'pending');
 assert.equal(item.page.status,'unknown');
 assert.equal(item.page.top,'待核');
 assert.ok(item.missing.some(x=>x.role==='referenceEntry'&&x.fields.includes('size')));
 assert.equal(item.evidence.length,Object.keys(raw.rows).length);
 assert.doesNotMatch(JSON.stringify(raw),/Arial|(?:40|50|四十|五十)\s*篇|万词|万字|2829\.htm|2025级/);
 for(const [key,row] of Object.entries(raw.rows)){
  assert.deepEqual(Object.keys(row),['scope']);
  const proof=item.evidence.find(x=>x.role===key);
  assert.equal(proof.sourceUrl,raw.source.locator);
  assert.ok(proof.section);
  assert.deepEqual(data(proof.fields),['scope']);
 }
 const saved=data(output(readPersonal(data(raw))));
 assert.deepEqual(saved.styles,{});
 assert.deepEqual(saved.review.sourceMissing,[]);
 assert.deepEqual(saved.rows,data(raw.rows));
 assert.deepEqual(saved.scope,data(raw.scope));
 assert.deepEqual(saved.source,data(raw.source));
 // A stray derived style in a copied JSON must not turn a notice into typesetting.
 const restored=data(output(readPersonal({...saved,styles:{body:{font:'合成测试'}}})));
 assert.deepEqual(restored,saved);
 raw.rows.body.scope='合成修改';
 item.evidence[0].fields.push('font');
 item.page.top=0;
 assert.deepEqual(data(api.get(item.id).rows),saved.rows);
}
assert.ok(api.list().every(x=>x.page.top==='待核'&&x.evidence[0].fields.length===1));
console.log('PASS NEFU 0502 | 2025 midterm and 2026 submission kept separate | source preserved | 0 styles after round trip');
