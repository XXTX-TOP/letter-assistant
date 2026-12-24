'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{performance}=require('node:perf_hooks');
const moduleIndex=require('../src/general-office-lexicon.js');
const root=path.join(__dirname,'../data/general-office-lexicon');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8'));
const words=catalog.terms.map(x=>x[0]);
assert.equal(words.length,4275);
assert.equal(new Set(words).size,words.length);
assert.deepEqual(words,[...words].sort());
const index=moduleIndex.create({schema:catalog.schema,words:words.join('\n')});
assert.equal(index.stats().loaded,false);
assert.equal(index.find('消防'),null,'low priority must not claim two-character anchor');
assert.equal(index.stats().loaded,false);
assert.equal(index.find('绩效考核制'),'度');
assert.equal(index.find('消防联动控制'),'盘');
assert.equal(index.find('渗漏检测'),'层');
assert.equal(index.find('系统管'),null,'ambiguous words cannot select an arbitrary candidate');
assert.equal(index.find('绩效考核制度'),null,'completed term not extended');
assert.equal(index.find('虚构地点2027'),null);
assert.equal(index.find('合同'),null);
assert.equal(index.find('x'.repeat(121)+'消防联动控制'),null);
assert.equal(index.stats().entries,4275);
// Full exact comparison with a deliberately slow reference is offline only.
const ref=line=>{
 if(typeof line!=='string'||line.length>120||!/[\u3400-\u9fff]{3}$/.test(line))return null;
 for(let n=Math.min(7,line.length);n>=3;n--){
  const key=line.slice(-n);if(!/^[\u3400-\u9fff]{2,8}$/.test(key))break;
  if(words.includes(key))return null;
  const matches=words.filter(word=>word.startsWith(key));
  if(matches.length)return matches.length===1?matches[0].slice(n):null;
 }
 return null;
};
const seen=new Set();let comparisons=0;
for(const word of words)for(let n=3;n<=word.length;n++){
 const prefix=word.slice(0,n);if(seen.has(prefix))continue;seen.add(prefix);
 for(const text of [prefix,'背景'+prefix]){
  assert.equal(index.find(text),ref(text),'binary lookup differs from strict reference');comparisons++;
 }
}
const sequence=['绩效考核制','消防联动控制','渗漏检测','系统管','设备管理制','其他内容'];
const start=performance.now();for(let i=0;i<100000;i++)index.find(sequence[i%sequence.length]);
const elapsed=performance.now()-start;
const sample=catalog.terms.find(x=>x[0]==='消防联动控制盘');
assert(sample&&sample[2].length&&catalog.standards[sample[2][0][0]][0]);
assert.equal(catalog.terms.filter(x=>x[1].length).length,470);
assert.equal(catalog.terms.filter(x=>x[2].length).length,3812);
const packed=JSON.stringify({words:words.join('\n')});
console.log(JSON.stringify({terms:words.length,comparisons,wordStringBytes:Buffer.byteLength(packed),iterations:100000,elapsedMs:Number(elapsed.toFixed(3)),note:'informational local timing only; release gate unchanged'}));
