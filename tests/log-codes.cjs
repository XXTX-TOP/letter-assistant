'use strict';
// Observe the real registry in a fresh in-memory journal, never saving data.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const script=fs.readFileSync('src/diagnostics.js','utf8');
const ctx={navigator:{},window:{addEventListener(){}},document:{addEventListener(){}},
 performance:{now:()=>1},setTimeout(){return 1},clearTimeout(){},crypto:require('node:crypto').webcrypto};
const anchor=" add('START');connect();";
assert.equal(script.split(anchor).length,2);
vm.runInNewContext(script.replace(anchor,anchor+
 'globalThis.inspect={events,size:()=>ruleIDs.size,staticCount,operations,suffixes,dictionary,isOperation,countKey,isFault,measures,identifiers,enumIndex,'+
 'activity,stageFlags,tracked,hasDuration,hasFault,get:key=>typeof ruleNumber==="function"?ruleNumber(key):ruleIDs.get(key)};'),ctx);
const api=ctx.inspect;
// Missing optional dimensions map to the same public zero as before. The
// fast path must not scan the enum, coerce an object, or intern caller text.
for(const [axis,list] of Object.entries(api.identifiers)){
 const saved=list.indexOf;
 list.indexOf=()=>{throw Error('scanned absent '+axis)};
 try{assert.equal(api.enumIndex(axis,undefined),0)}finally{delete list.indexOf}
 for(const value of [...list,null,'__proto__','constructor',0,{toString(){throw Error('unexpected coercion')}}]){
  assert.equal(api.enumIndex(axis,value),Math.max(0,saved.call(list,value)));
 }
}
const names=Object.keys(api.operations),tags=Object.keys(api.suffixes);
const cold=api.size(),full=api.staticCount+tags.length*names.length;
console.log('journal code slots at startup',cold,'public codes',full);
assert.equal(cold,api.staticCount,'generated outcome codes are unused at startup');
const expected=names.flatMap(n=>tags.map(t=>n+'_'+t));
const all=Object.keys(api.dictionary());
assert.deepEqual(all.slice(api.staticCount),expected);
assert.equal(api.size(),cold,'listing public names must not populate live counters');
for(const bad of ['constructor_OK','__proto___FAIL','WORD_OPEN_FAIL_','WORD_OPEN','WORD_OPEN_FAIL\n',
 '_OK','LOCAL_TEXT_BEGIN_OK','DOES_NOT_EXIST_OK','TAIL'.repeat(256)+'_FAIL',null,7,['WORD_OPEN_FAIL']]){
 assert.equal(api.get(bad),undefined);assert.equal(api.isOperation(bad),false);
}
assert.equal(api.size(),cold);
const id='WORD_OPEN_FAIL';
assert.equal(api.get(id),all.indexOf(id));
assert.equal(api.size(),cold+1);
assert.ok(api.isFault(id));assert.equal(api.size(),cold+1);
// Lookup in reverse order so insertion order cannot stand in for the
// original mixed-radix key. This includes the integer zero.
const keys=new Set();
for(let i=all.length-1;i>=0;i--){
 const key=all[i];
 assert.equal(api.get(key),i,key);
 assert.equal(api.isOperation(key),i>=api.staticCount,key);
 if(i>=api.staticCount){
  assert.equal(api.measures(key),!key.endsWith('_BEGIN'));
  assert.equal(api.isFault(key),key.endsWith('_FAIL'));
 }else{
  const flags=api.stageFlags[i],active=Object.hasOwn(api.activity,key);
  assert.equal(!!(flags&api.tracked),active,key);
  assert.equal(!!(flags&api.hasDuration),active&&api.measures(key),key);
  assert.equal(!!(flags&api.hasFault),active&&api.isFault(key),key);
 }
 const code=api.countKey(key,0,0,0);
 assert(Number.isSafeInteger(code));keys.add(code);
}
assert.equal(keys.size,full);assert.equal(api.size(),full);
console.log('PASS on-demand event codes, reverse lookup, original ids, labels and rejection of unknown input');
// Exactly one fixed source tuple per origin on repeated saves. Event
// numbers and document identities still advance. Never intern user data.
{
 const j=ctx.letterLog;
 const stages=[];
 for(const tag of [13,13,15,13]){
  j.newDocument();
  j.add('SAVE',{source:tag,comment:'synthetic',bytes:'not numeric'},7);
  stages.push(api.events().at(-1));
 }
 const count=new Set(stages.map(e=>e.values)).size;
 console.log('four isolated saves retained',count,'source-only field objects');
 assert.equal(count,2);
 assert.equal(new Set(stages.map(e=>e.doc)).size,4);
 assert.equal(new Set(stages.map(e=>e.id)).size,4);
 assert.deepEqual(stages.map(e=>e.values.source),[13,13,15,13]);
 assert(stages.every(e=>Object.isFrozen(e.values)&&Object.keys(e.values).join(',')==='source'));
 const report=j.report();
 report.events.at(-1).values.source=14;
 assert.equal(report.events.at(-2).values.source,15);
 assert.equal(j.report().events.at(-1).values.source,13);
 j.add('SAVE',{source:13,count:2.25,bytes:127},7);
 const other=api.events().at(-1);
 assert.equal(other.values.bytes,127);assert.equal(other.values.count,2.25);
 assert.notEqual(other.values,stages[0].values);
 j.add('SAVE',{source:13,bytes:0},7);
 assert.equal(api.events().at(-1).values.bytes,0);
 const input={get source(){return this.called++===0?13:'synthetic'},called:0};
 j.add('SAVE',input);
 assert.equal(input.called,1);
 assert.equal(api.events().at(-1).values.source,13);
 assert.equal(api.events().at(-1).values,stages[0].values);
}
console.log('PASS immutable sparse fields, distinct events and numeric data, isolated readers');
