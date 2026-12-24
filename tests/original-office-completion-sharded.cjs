'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{execFileSync}=require('node:child_process'),{performance}=require('node:perf_hooks'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),payload=JSON.parse(execFileSync('python3',['-B',path.join(__dirname,'original-office-completion-sharded-fixture.py')],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024}));
const api=require('../src/original-office-completion.js'),data=payload.scale,scale=api.create(data),normal=api.create(payload.normal);
const normalRows=payload.normal.wordCount+payload.normal.phraseCount+payload.normal.anchors.length,scaleRows=data.wordCount+data.phraseCount+data.anchors.length;
assert.equal(normalRows,1693);assert(scaleRows>=5000);assert.equal(scaleRows-normalRows,payload.syntheticWords.length+payload.syntheticPhrases.length);
assert.equal(scale.stats().words.loaded,false);assert.equal(data.schema,'letter-original-completion/packed-v3');assert.equal(payload.schemaRejections.length,11);
assert.equal(scale.stats().wordPages,3);assert.equal(scale.stats().phrasePages,4);
const wordUnits=data.wordPages.reduce((n,v)=>n+v.length,0),phraseUnits=data.phrasePages.reduce((n,v)=>n+v.length,0);
assert.equal(wordUnits,data.wordCount*8);assert.equal(phraseUnits,data.phraseRecordCount*33);assert(wordUnits+phraseUnits<=160000);
assert.equal(payload.wordRange[0],1700);assert.equal(payload.wordRange[1],2499);assert(payload.phraseRanges.some(r=>r[3]));
const tests=[];
for(const term of payload.syntheticWords){
 const prefix=term.slice(0,-1),suffix=term.slice(-1);
 for(const line of [prefix,'现场核查，'+prefix]){
  assert.deepEqual(scale.resolve('工作联系函',line,true),{source:'word',decision:{type:'unique',suffix,alternatives:[],count:1}});
  tests.push(['工作联系函',line])
 }
 assert.equal(scale.resolve('工作联系函',term,true),null);
 assert.equal(scale.resolve('工作联系函','账号密码：'+prefix,true),null);
 assert.equal(scale.resolve('工作联系函',prefix,false),null);
}
const kinds=['函','请示','报告','通知','纪要'];
for(const text of payload.syntheticPhrases){
 const prefix=text.slice(0,-1);
 for(const kind of kinds){
  assert.deepEqual(scale.matchPhrase(kind,prefix),{decision:{type:'unique',suffix:'。',alternatives:[],count:1},matchedLength:prefix.length});
  assert.equal(scale.matchPhrase(kind,text),null);
  assert.equal(scale.matchPhrase(kind,'姓名：'+prefix),null);
 }
 tests.push(['函',prefix])
}
const opts=payload.wide.map(v=>v.slice(3)).sort();
const wanted={source:'word',decision:{type:'choices',suffix:null,count:800,alternatives:opts.slice(0,5)}};
assert.deepEqual(scale.resolve('工作联系函','㐀㐁㐂',true),wanted);
// Additional same-size synthetic variants verify shared suffix and exact
// complete-word barrier across the very same physical boundary.
function reword(transform){
 const rows=data.wordPages.flatMap(p=>Array.from({length:p.length/8},(_,i)=>p.slice(i*8,(i+1)*8).trimEnd()));
 const changed=rows.map(transform),pages=[];
 for(let i=0;i<changed.length;i+=2048)pages.push(changed.slice(i,i+2048).map(t=>t.padEnd(8)).join(''));
 return api.create({...data,wordPages:pages});
}
const sharedWide=reword(t=>t.startsWith('㐀㐁㐂')?'㐀㐁㐂㐃'+t.slice(3):t);
assert.deepEqual(sharedWide.resolve('工作联系函','㐀㐁㐂',true),{source:'word',decision:{type:'shared',suffix:'㐃',count:800,alternatives:opts.slice(0,5).map(t=>'㐃'+t)}});
const completeWide=reword(t=>t===payload.wide[0]?'㐀㐁㐂':t);
assert.equal(completeWide.resolve('工作联系函','㐀㐁㐂',true),null);
const sharedPhrasePages=data.phrasePages.map(p=>Array.from({length:p.length/33},(_,i)=>{
 const t=p.slice(i*33,(i+1)*33).trimEnd();
 return (t.slice(1).startsWith('㐅㐆㐇㐈㐉')?t.slice(0,6)+'㐊'+t.slice(6):t).padEnd(33)
}).join(''));
const sharedPhrase=api.create({...data,phrasePages:sharedPhrasePages});
for(const kind of ['请示','纪要'])assert.deepEqual(sharedPhrase.matchPhrase(kind,'㐅㐆㐇㐈㐉'),{matchedLength:5,decision:{type:'shared',suffix:'㐊',count:220,alternatives:payload.widePhrases.map(t=>'㐊'+t.slice(5)).sort().slice(0,5)}});
const sub=payload.wide.filter(v=>v.startsWith('㐀㐁㐂㐠')).map(v=>v.slice(4)).sort();
assert.deepEqual(scale.resolve('工作联系函','㐀㐁㐂㐠',true),{source:'word',decision:{type:'choices',suffix:null,count:100,alternatives:sub.slice(0,5)}});
for(const kind of kinds){
 const expected=payload.widePhrases.map(v=>v.slice(5)).sort().slice(0,5);
 assert.deepEqual(scale.matchPhrase(kind,'㐅㐆㐇㐈㐉'),{matchedLength:5,decision:{type:'choices',suffix:null,count:220,alternatives:expected}});
}
// Boundary records have independently defined synthetic terms. Exact completion
// on either side of a page boundary must never add another suffix.
for(const page of data.wordPages.slice(0,-1)){
 const text=page.slice(-8).trimEnd();assert.equal(scale.resolve('工作联系函',text,true),null);
}
for(const page of data.wordPages.slice(1)){
 const text=page.slice(0,8).trimEnd();assert.equal(scale.resolve('工作联系函',text,true),null)
}
for(const line of ['㐀㐁𠀀','㐀㐁㐂😀','㐘㐙㐚㐛㐜㐝㐞㐟','㐘㐙㐚㐛㐜㐝㐟㐞','房号：㐀㐁㐂'])assert.equal(scale.resolve('工作联系函',line,true),null);
const bad=[],disabled=(label,x)=>{const r=api.create(x);assert.equal(r.stats().words.entries,0,label);assert.equal(r.resolve('工作联系函','㐀㐁㐂',true),null,label);assert.equal(r.resolve('工作联系函','变频恒压供水',true),null,label);assert.equal(r.matchPhrase('函','㐅㐆㐇㐈㐉'),null,label);bad.push(label)};
const change=(pages,index,width,record)=>pages.map((p,i)=>i===0?p.slice(0,index*width)+record.padEnd(width)+p.slice((index+1)*width):p);
disabled('missing page',{...data,wordPages:data.wordPages.slice(1)});
disabled('short page',{...data,phrasePages:[data.phrasePages[0].slice(1),...data.phrasePages.slice(1)]});
disabled('duplicate page',{...data,wordPages:[data.wordPages[0],data.wordPages[0],data.wordPages[2]]});
disabled('swapped boundary',{...data,wordPages:[data.wordPages[1],data.wordPages[0],data.wordPages[2]]});
disabled('interior duplicate',{...data,wordPages:change(data.wordPages,100,8,data.wordPages[0].slice(99*8,100*8).trimEnd())});
disabled('interior private',{...data,wordPages:change(data.wordPages,100,8,'账号密码记录')});
disabled('interior padding',{...data,wordPages:change(data.wordPages,100,8,'㐀 㐁㐂')});
disabled('interior supplementary',{...data,wordPages:change(data.wordPages,100,8,'㐀㐁𠀀㐂')});
disabled('interior phrase duplicate',{...data,phrasePages:change(data.phrasePages,100,33,data.phrasePages[0].slice(99*33,100*33).trimEnd())});
disabled('interior phrase privacy',{...data,phrasePages:change(data.phrasePages,100,33,'0账号密码记录。')});
disabled('unknown field',{...data,wordTable:''});
disabled('excess word count',{...data,wordCount:8193});
disabled('excess phrase count',{...data,phraseCount:2049});
disabled('wrong declared unique count',{...data,phraseCount:data.phraseCount+1});
disabled('empty anchor manifest',{...data,anchors:[]});
disabled('excess record count',{...data,phraseRecordCount:8193});
disabled('packed byte ceiling',{...data,wordCount:8192,phraseRecordCount:5000,phraseCount:1100});
disabled('legacy unchanged',{...payload.normal,wordCount:2049});
assert.throws(()=>api.create({...data,anchors:[['馈',['线','线']]]}));
const copy={...data,wordPages:data.wordPages.slice(),phrasePages:data.phrasePages.slice(),anchors:data.anchors.map(([k,v])=>[k,v.slice()])};
const live=api.create(copy),anchor=copy.anchors[0][0],anchorExpected=live.short('工作联系函',anchor);assert(anchorExpected);copy.wordPages[0]='';copy.anchors[0][1].splice(0,copy.anchors[0][1].length);assert.deepEqual(live.short('工作联系函',anchor),anchorExpected);assert.deepEqual(live.resolve('工作联系函','㐀㐁㐂',true),wanted);
const pct=(x,p)=>x.slice().sort((a,b)=>a-b)[Math.floor(x.length*p)];
const init=[],cold=[],warm=[],total=[];
for(let i=0;i<80;i++){const start=performance.now();const r=api.create(data);const mid=performance.now();const [k,line]=tests[i%tests.length];r.resolve(k,line,true);const end=performance.now();init.push(mid-start);cold.push(end-mid);total.push(end-start)}
for(let i=0;i<3000;i++){const [k,line]=tests[i%tests.length];scale.resolve(k,line,true)}
for(let i=0;i<40000;i++){const [k,line]=tests[i%tests.length];const start=performance.now();scale.resolve(k,line,true);warm.push(performance.now()-start)}
// Real v2 production created in the same run and all legacy format limits stay.
assert.equal(normal.stats().words.entries,payload.normal.wordCount);
const result={normalRows,scaleRows,syntheticOnly:scaleRows-normalRows,scaleWords:data.wordCount,scalePhrases:data.phraseCount,scalePhraseRecords:data.phraseRecordCount,wordUnits,phraseUnits,wordPages:scale.stats().wordPages,phrasePages:scale.stats().phrasePages,wordRange:payload.wordRange,phraseRanges:payload.phraseRanges,compilerRejections:payload.schemaRejections,runtimeRejections:bad,wordCases:payload.syntheticWords.length*5,phraseCases:payload.syntheticPhrases.length*15,initP95:pct(init,.95),coldFirstLookupP95:pct(cold,.95),initPlusColdP95:pct(total,.95),warmLookupP95:pct(warm,.95),note:'synthetic capacity only; init validates every record, first lookup measured separately; not real user typing or formal release benchmark'};
console.log(JSON.stringify(result));
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(data));
