'use strict';
// Observe the real registry in a fresh in-memory journal, never saving data.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const script=fs.readFileSync('src/diagnostics.js','utf8');
const ctx={navigator:{},window:{addEventListener(){}},document:{addEventListener(){}},
 performance:{now:()=>1},setTimeout(){return 1},clearTimeout(){},crypto:require('node:crypto').webcrypto};
const anchor=" add('START');connect();";
assert.equal(script.split(anchor).length,2);
vm.runInNewContext(script.replace(anchor,anchor+
 'globalThis.inspect={size:()=>ruleIDs.size,staticCount,operations,suffixes,dictionary,isOperation,countKey,isFault,measures,'+
 'get:key=>typeof ruleNumber==="function"?ruleNumber(key):ruleIDs.get(key)};'),ctx);
const api=ctx.inspect;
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
 }
 const code=api.countKey(key,0,0,0);
 assert(Number.isSafeInteger(code));keys.add(code);
}
assert.equal(keys.size,full);assert.equal(api.size(),full);
console.log('PASS on-demand event codes, reverse lookup, original ids, labels and rejection of unknown input');
