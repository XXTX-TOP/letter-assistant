'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process'),{performance}=require('node:perf_hooks');
const {create}=require('../src/phrase-index.js');
const source=fs.readFileSync(path.join(__dirname,'../src/inline-completion.js'),'utf8');
const a=source.indexOf(' const groups='),b=source.indexOf(' const owns=');
assert(a>=0&&b>a);
const {groups,types}=new Function(source.slice(a,b)+'return {groups,types}')();
const file=path.resolve(__dirname,'../data/professional-phrases.v1.json');
const termFile=path.resolve(__dirname,'../data/engineering-terms.v1.json');
const compile=(path,terms=termFile)=>spawnSync('python3',['-B','-c','import json,sys; from phrase_catalog import compile_catalog; print(json.dumps(compile_catalog(sys.argv[1],sys.argv[2])))',path,terms],{encoding:'utf-8',cwd:pathRoot});
const pathRoot=path.resolve(__dirname,'..');
const run=compile(file);assert.equal(run.status,0,run.stderr);
const data=JSON.parse(run.stdout),asset=JSON.parse(fs.readFileSync(file,'utf8'));
assert.equal(data.rows.length,250);assert.equal(Object.keys(data).sort().join(','),'rows,schema,terms');
const terms=JSON.parse(fs.readFileSync(termFile,'utf8'));
assert.equal(data.terms.length,36);
assert(!JSON.stringify(data).includes('semanticReviewShortlist'));
const engine=create(groups,types,data);assert(engine.stats.maxPrefix<=31&&engine.stats.prefixes<=engine.stats.entries&&engine.stats.maxBucket<=64);
assert.equal(Object.values(groups).flat().length,23);
const examples=[
 ['工作联系函','烦请贵中心','协助核实相关情况。'],
 ['请示','妥否，','请批示。'],
 ['报告','现将有关情况','报告如下：'],
 ['公告','现将有关事项','通知如下：'],
 ['协调函','请协助提供拟移交','资料清单。'],
 ['整改函','建议在整改完成后','安排复查。'],
 ['专题报告','有关统计结果拟经','核对后另行说明。'],
 ['请示','拟请对以下事项','予以审议。'],
 ['通知','请注意保持公共','通行区域畅通。'],
 ['纪要','拟将相关待办事项','逐项列示。'],
 ['请示','请协助提供拟移交',null],
 ['请示','请注意保持公共',null],
 ['未知','请协助提供拟移交',null],
 ['函','请协',null],
 ['函','编号A001，建议在整改完成后',null],
 ['函','房号，建议在整改完成后',null],
 ['函','甲'.repeat(121)+'请协助提供拟移交',null],
 ['函','请协助提供拟移交资料清单。',null],
 ['纪要','拟将',null],
 ['函','文号：烦请贵中心',null],
 ['函','请协助提供拟移交\n',null],
 ['工作联系函','渗漏','水'],['函','发现渗漏','水'],['函','未见渗漏','水'],
 ['函','排水','管道'],['函','消防','系统'],['函','墙面','基层'],
 ['函','多数渗漏',null],['函','渗漏水',null],['函','房号：渗漏',null],['函','编号A100渗漏',null],
 ['未知','渗漏',null],['函','情况',null],['函','建议明确整改','措施及实施条件。']
];
for(const [kind,line,want] of examples)assert.equal(engine.find(kind,line),want,kind+': '+line);
for(const term of terms.entries)for(const kind of term.kinds)assert.equal(engine.find(kind,term.anchor),term.suffix,kind+' '+term.anchor);
// Exhaustive equivalent output for all catalog prefixes against a simple
// reference that deliberately expands every prefix. It is test-only memory.
const reference=new Map(),roles={letter:['coordination','suggestion','problem','closing'],request:['request','problem','suggestion','coordination'],report:['report','problem','suggestion','coordination','closing'],notice:['notice','problem'],minutes:['minutes','coordination','suggestion','problem']};
const kindGroup={'函':'letter','请示':'request','报告':'report','通知':'notice','纪要':'minutes'};
function add(group,phrase,rank,order,id,legacy){
 for(let n=3;n<phrase.length;n++){
  const prefix=phrase.slice(0,n);
  if(!legacy&&(prefix.match(/[\u3400-\u9fff]/gu)||[]).length<3)continue;
  const key=group+'|'+prefix,old=reference.get(key);
  if(!old||rank<old.rank||rank===old.rank&&(order<old.order||order===old.order&&id<old.id))
   reference.set(key,{rank,order,id,suffix:phrase.slice(n)});
 }
}
for(const [group,phrases] of Object.entries(groups))phrases.forEach((phrase,i)=>add(group,phrase,-1,i,String(i),true));
for(const [id,phrase,kinds,role,priority] of data.rows)for(const kind of kinds)add(kindGroup[kind],phrase,roles[kindGroup[kind]].indexOf(role),priority,id,false);
let equivalentChecks=0;
for(const text of [...Object.values(groups).flat(),...data.rows.map(row=>row[1])])
 for(let n=3;n<=text.length;n++)for(const [kind,group] of Object.entries(types)){
  const line=text.slice(0,n);let wanted=null;
  for(let p=Math.min(line.length,31);p>=3;p--){const match=reference.get(group+'|'+line.slice(-p));if(match){wanted=match.suffix;break}}
  assert.equal(engine.find(kind,line),wanted??engine.findShort(kind,line),kind+' '+line);
  equivalentChecks++;
 }
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'phrase-schema-'));
try{
 for(const mutate of [
  a=>{a.schema='unknown'},a=>{a.entries[0].text='手机号码：'},a=>{a.entries[0].id=a.entries[1].id},
  a=>{a.entries[0].text='坏</script>'},a=>{a.entries[0].kinds=['未知']},a=>{a.entries[0].minPrefix=1}
 ]){const q=JSON.parse(JSON.stringify(asset));mutate(q);const p=path.join(tmp,'input.json');fs.writeFileSync(p,JSON.stringify(q));assert.notEqual(compile(p).status,0)}
 for(const mutate of [a=>{a.entries[0].anchor='渗'},a=>{a.entries[0].suffix='水123'},a=>{a.entries[1].anchor=a.entries[0].anchor},a=>{a.entries[0].suffix='身份证'}]){const q=JSON.parse(JSON.stringify(terms));mutate(q);const p=path.join(tmp,'terms.json');fs.writeFileSync(p,JSON.stringify(q));assert.notEqual(compile(file,p).status,0)}
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
// A measured, informational microbenchmark, not a release performance claim.
const lines=examples.map(([k,l])=>[k,l]);
for(let i=0;i<1000;i++)engine.find(...lines[i%lines.length]);
const runs=[];let count=0;
for(let round=0;round<5;round++){
 const start=performance.now();
 for(let i=0;i<20000;i++)count+=engine.find(...lines[i%lines.length])!==null;
 runs.push(performance.now()-start);
}
assert(count>0);runs.sort((a,b)=>a-b);
console.log(JSON.stringify({phrases:273,newPhrases:250,examples:examples.length,schemaRejections:10,shortAnchors:engine.stats.shortAnchors,shortKindChecks:terms.entries.reduce((n,x)=>n+x.kinds.length,0),prefixBuckets:engine.stats.prefixes,maxBucket:engine.stats.maxBucket,equivalentChecks,maxLookups:engine.stats.maxPrefix-2,lookup100kMedianMsPer20k:runs[2],samplesMs:runs}));
console.log('PASS professional phrase index, legacy behavior, schema and privacy boundaries');

// New typed-context protections also apply before dictionary short/long lookup.
// Do not conflate public dictionary source words with actual private input.
for(const kind of Object.keys(types))for(const marker of ['账号','账户','密码','密钥','金额','单价','银行卡','合同编号']){
 assert.equal(engine.find(kind,marker+'，核查电梯'),null,kind+' '+marker+' short');
 assert.equal(engine.find(kind,marker+'，需要进一步核实'),null,kind+' '+marker+' phrase');
}
console.log('PASS typed sensitive marker rejection across all existing document aliases');
