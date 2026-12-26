'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{performance}=require('node:perf_hooks');
const root=path.resolve(__dirname,'..'),payload=JSON.parse(execFileSync('python3',['-B',path.join(__dirname,'original-office-completion-compact-fixture.py')],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024}));
const api=require('../src/original-office-completion.js'),scale=api.create(payload.scale),normal=api.create(payload.normal);
const normalRows=payload.normal.wordCount+payload.normal.phraseCount+payload.normal.anchors.length;
const scaleRows=payload.scale.wordCount+payload.scale.phraseCount+payload.scale.anchors.length;
assert(normalRows>=782);assert(scaleRows>=1802);assert.equal(scaleRows-normalRows,payload.syntheticWords.length+payload.syntheticPhrases.length);
assert.equal(payload.schemaRejections,5);assert.equal(normal.stats().words.loaded,false);assert.equal(scale.stats().words.loaded,false);
assert.equal(payload.scale.wordTable.length,payload.scale.wordCount*8);assert.equal(payload.scale.phraseTable.length,payload.scale.phraseRecordCount*33);
assert(!api.create({...payload.scale,wordCount:2049}).resolve('工作联系函','变频恒压供水',true));
assert(!api.create({...payload.scale,phraseTable:payload.scale.phraseTable.slice(1)}).resolve('工作联系函','变频恒压供水',true));
const tests=[];
for(const term of payload.syntheticWords){
 const prefix=term.slice(0,-1),expected=term.slice(-1);
 for(const line of [prefix,'现场核查，'+prefix]){
  assert.deepEqual(scale.resolve('工作联系函',line,true),{source:'word',decision:{type:'unique',suffix:expected,alternatives:[],count:1}});
  tests.push(line);
 }
 assert.equal(scale.resolve('工作联系函',term,true),null);
 assert.equal(scale.resolve('工作联系函','房号：'+prefix,true),null);
 assert.equal(scale.resolve('工作联系函',prefix,false),null);
}
for(const phrase of payload.syntheticPhrases){
 const prefix=phrase.slice(0,-1);
 for(const kind of ['函','报告','通知','请示','纪要']){
  assert.deepEqual(scale.matchPhrase(kind,prefix),{decision:{type:'unique',suffix:'。',alternatives:[],count:1},matchedLength:prefix.length});
  assert.equal(scale.matchPhrase(kind,phrase),null);
  assert.equal(scale.matchPhrase(kind,'姓名：'+prefix),null);
 }
 tests.push(prefix);
}
// Independent expected lexicographic endpoints and alternatives calculated
// from the original synthetic records, not from the packed algorithm.
const options=payload.syntheticWords.map(t=>t.slice(3)).sort();
assert.deepEqual(scale.resolve('工作联系函','㐀㐁㐂',true),{source:'word',decision:{type:'choices',suffix:null,count:payload.syntheticWords.length,alternatives:options.slice(0,5)}});
const sharedOptions=payload.syntheticWords.filter(x=>x.startsWith('㐀㐁㐂㐠')).map(x=>x.slice(4)).sort();
assert.deepEqual(scale.resolve('工作联系函','㐀㐁㐂㐠',true),{source:'word',decision:{type:'choices',suffix:null,count:100,alternatives:sharedOptions.slice(0,5)}});
assert.deepEqual(scale.matchPhrase('函','㐅㐆㐇㐈㐉'),{matchedLength:5,decision:{type:'choices',suffix:null,count:payload.syntheticPhrases.length,alternatives:payload.syntheticPhrases.map(x=>x.slice(5)).sort().slice(0,5)}});
const percentile=(a,n)=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length*n)];
const cold=[],warm=[];
for(let i=0;i<200;i++){const start=performance.now();const r=api.create(payload.scale);r.resolve('工作联系函',tests[i%tests.length],true);cold.push(performance.now()-start)}
for(let i=0;i<3000;i++)scale.resolve('工作联系函',tests[i%tests.length],true);
for(let i=0;i<40000;i++){const start=performance.now();scale.resolve('工作联系函',tests[i%tests.length],true);warm.push(performance.now()-start)}
console.log(JSON.stringify({normalRows,scaleRows,syntheticOnly:scaleRows-normalRows,scaleWords:payload.scale.wordCount,scalePhrases:payload.scale.phraseCount,scalePhraseRecords:payload.scale.phraseRecordCount,wordUnits:payload.scale.wordTable.length,phraseUnits:payload.scale.phraseTable.length,schemaRejections:5,wordCases:payload.syntheticWords.length*5,phraseCases:payload.syntheticPhrases.length*5*3,wideRanges:[payload.syntheticWords.length,100,payload.syntheticPhrases.length],coldP95:percentile(cold,.95),warmP95:percentile(warm,.95),note:'Synthetic capacity only, no production vocabulary or UI timing'}));
if(process.argv[2]){fs.writeFileSync(process.argv[2],JSON.stringify(payload.scale));}
