'use strict';
const assert=require('node:assert/strict'),words=require('../src/professional-word-candidates.js');
const {createPreferences,KEY}=require('../src/adaptive-completion.js');
const memory=new Map(),storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
const ids=words.learningIds;
assert(ids.length>20&&new Set(ids).size===ids.length&&ids.every(x=>/^w[0-9a-f]{8}$/.test(x)));
const create=()=>createPreferences(ids,storage);
const base=words.find('工作联系函','水');
const rows=words.learningRows('工作联系函','水',base);
const id=rows.find(x=>x.suffix==='管').id;
let p=create();
assert(!p.enabled());assert.equal(storage.getItem(KEY),null);
assert.equal(p.change(id,1),0);assert(p.setEnabled(true));
for(let i=0;i<3;i++)assert.equal(p.change(id,1),1);
assert.deepEqual(p.rank(rows).map(x=>x.suffix),['表','管','泵','井','位']);
for(let i=0;i<40;i++)p.change(id,1);
assert.equal(JSON.parse(p.serialize()).counts[0][1],31);
assert.equal(p.rank(rows)[0].suffix,'表');
// Strong learned frequency cannot move the primary even when preferred terms shift.
assert.deepEqual(p.rank(rows).map(x=>x.suffix),['表','管','泵','井','位']);
const serialized=p.serialize();
assert(!/[\u3400-\u9fff]/.test(serialized)&&!serialized.includes('time')&&!serialized.includes('doc'));
let restored=create();assert(restored.enabled());assert.equal(restored.count(),31);
assert(restored.setEnabled(false));assert.deepEqual(restored.rank(rows),rows);
assert(restored.setEnabled(true));assert.equal(restored.rank(rows)[1].suffix,'管');
assert(restored.clear());assert.equal(restored.count(),0);assert.deepEqual(restored.rank(rows),rows);
const pump=rows.find(x=>x.suffix==='泵').id;
for(let i=0;i<3;i++)restored.change(id,1);assert.equal(restored.rank(rows)[1].suffix,'管');
for(let i=0;i<4;i++)restored.change(pump,1);assert.equal(restored.rank(rows)[1].suffix,'泵');assert.equal(restored.rank(rows)[0].suffix,'表');
restored.clear();
for(const line of ['房号水','账号水','水泵运行，检查水','消防','电梯','检查门','余额水','联系地址水'])
 assert.equal(words.learningRows('工作联系函',line,words.find('工作联系函',line)),null,line);
assert.equal(words.learningRows('未知','水',base),null);
assert.equal(words.learningRows('工作联系函','水',['表','危险','井']),null);
assert.equal(words.learningRows('工作联系函','水',['管','表','泵','井','位']),null);
assert.equal(words.learningRows('工作联系函','水',base).find(x=>x.suffix==='管').id,id,'stable public ID');
const stale=create();restored.change(id,1);assert.equal(stale.change(id,1),0);assert(!stale.available());
for(const value of ['{"v":1,"enabled":true,"counts":[["wffffffff",1]]}','{"v":1,"enabled":true,"counts":[["'+id+'",32]]}','{"v":1,"enabled":true,"counts":[],"doc":"content"}']){
 memory.set(KEY,value);const other=create();assert(!other.enabled()&&!other.available());assert(other.canClear());assert(other.clear());assert(other.available()&&!other.enabled()&&other.count()===0);assert.equal(storage.getItem(KEY),null);
}
console.log('PASS public-only stable IDs, explicit opt-in, adjacent alternative-only, capped counts, disabled/clear, stale storage and sensitive/context refusal');
