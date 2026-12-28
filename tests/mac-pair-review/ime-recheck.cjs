'use strict';
// Host-only orchestration. The application runs solely in disposable offline
// containers. Never evaluate archive code in the process which holds answers.
const fs=require('node:fs'),path=require('node:path'),A=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {sha,parse}=require('./bridge.cjs');
const {hashes,verify,load,driver}=require('./fixture.cjs');
const lock=require('./lock.json'),{remote,allowed,probe}=require('./transport.cjs');
const {prep,target,control}=require('./measure.cjs');
// Historical evidence only. No first-round result may be promoted by this job.
const first={
  commit:'100384ecfd256d1dbb930b1c7c30228afcb4a45c',tree:'cf864abecc0ea1b59444120147f4ecc280e9bf51',
  run:'52298879149',attempt:'1',each:{passed:23,inconclusive:['N17','N18','N19'],failed:0,invalid:0},
  archiveSha256:'774e17f5960e447fc92f773a58d0780903602b78087ff3b13c075e63dc151331',
  jsonSha256:'5924e00b248a68ffde6b93eda373d61e1f9be8b8981ec212adc4d921a3ffedc5',
  runtimeTar:'19b2d8ebda571bf1ab5c1c8b399a91abf28240db9640196d21836d1f774815da'
};
const sources=['src','data','build.py','completion_catalog.py','phrase_catalog.py','general_lexicon_catalog.py',
  'original_completion_catalog.py','packaging/NativeFormControl.swift','packaging/NativeFormBridge.swift'];
const e=process.env;
function hosted(){
 A.ok(e.GITHUB_ACTIONS==='true'&&e.RUNNER_ENVIRONMENT==='github-hosted'&&process.platform==='linux'&&process.arch==='x64');
 A.equal(e.GITHUB_REPOSITORY_ID,'1494600358');A.equal(e.GITHUB_REPOSITORY,'XXTX-TOP/letter-assistant');
 A.equal(e.GITHUB_ACTOR_ID,'69441812');A.equal(e.GITHUB_ACTOR,'XXTX-TOP');A.equal(e.GITHUB_TRIGGERING_ACTOR,'XXTX-TOP');
 A.equal(e.GITHUB_EVENT_NAME,'push');A.equal(e.GITHUB_RUN_ATTEMPT,'1');
 A.equal(e.GITHUB_REF,'refs/heads/codex/mac-context-experiment-1228');
 A.match(e.GITHUB_SHA,/^[a-f0-9]{40}$/);A.match(e.GITHUB_RUN_ID,/^\d+$/);A.match(e.RUNNER_TEMP,/^\/[a-zA-Z0-9_./-]+$/);
}
function extract(unit,drivers){
 const git=(...args)=>execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null',...args],{
   cwd:path.resolve(__dirname,'../..'),maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe'],
   env:{PATH:'/usr/bin:/bin',LANG:'C',GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',
    GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}});
 const revision=(...args)=>git(...args).toString().trim();
 A.equal(revision('rev-parse','HEAD'),e.GITHUB_SHA);
 A.equal(revision('show','-s','--format=%P','HEAD'),first.commit);
 A.equal(revision('rev-parse',first.commit+'^{tree}'),first.tree);
 A.equal(revision('show','-s','--format=%P',first.commit),lock.candidate);
 A.equal(revision('rev-parse',lock.candidate+'^{tree}'),lock.tree);
 const changed=git('diff','--name-only','--no-renames','-z',first.commit,'HEAD').toString().split('\0').filter(Boolean);
 A.deepEqual(changed.sort(),['.github/workflows/mac-ime-evidence.yml','tests/mac-pair-review/ime-recheck.cjs']);
 const entries=git('ls-tree','-rz',lock.candidate,'--',...sources).toString().split('\0').filter(Boolean);
 A.equal(sha(entries.join('\0')),lock.manifest);
 const old=process.umask(0o022);
 try{
   for(const dir of [unit,drivers])fs.mkdirSync(dir,{mode:0o755});
   for(const line of entries){
     const [,oid,p]=/^100(?:644|755) blob ([0-9a-f]{40})\t([a-zA-Z0-9./_-]+)$/.exec(line);
     A.ok(p.split('/').every(k=>k&&k!=='.'&&k!=='..'&&k!=='.git'));
     const dest=path.join(unit,p);fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o755});
     const bytes=git('cat-file','blob',oid);
     if(p==='packaging/NativeFormControl.swift')A.equal(sha(bytes),lock.host);
     fs.writeFileSync(dest,bytes,{flag:'wx',mode:0o444});
   }
   const fixture=driver(lock.host);A.equal(sha(fixture),lock.adapter);
   for(const [p,b] of [['field.cjs',fixture],['toggle.cjs',load('toggle.cjs')],['worker.cjs',load('worker.cjs')]])
     fs.writeFileSync(path.join(drivers,p),b,{flag:'wx',mode:0o444});
 }finally{process.umask(old)}
}
// The plan is a pure function of the frozen inputs. No lexicon, reference
// answer, model result, alternate spelling or search-dependent stopping rule.
function plan(){
 verify();
 const protocol=JSON.parse(load('protocol.json'));
 const {positive,guards}=prep(JSON.parse(load('cases.json')),protocol);
 const chosen=guards.filter(r=>first.each.inconclusive.includes(r.id));
 A.deepEqual(chosen.map(r=>r.id),first.each.inconclusive);
 const key=r=>JSON.stringify([r.kind,r.surface,r.subject,r.left]);
 // Index prior tests for exclusion only. No query is sent for those cases.
 const used=new Set(guards.filter(r=>!chosen.includes(r)).map(key));
 for(const r of positive)for(let j=0;j<[...r.canonical].length;j++)
   used.add(key({...r,left:r.left+target(r,j).prefix}));
 const rows=[];
 for(const r of chosen){
   A.equal(r.mode,'marked');A.equal(r.expectation,'silence');A.deepEqual(r.forbidden,[]);
   const cut=r.left.lastIndexOf('\n')+1,history=r.left.slice(0,cut),tail=Array.from(r.left.slice(cut));
   const points=[];
   for(let n=1;n<=tail.length;n++){
     const left=history+tail.slice(0,n).join('');
     const input={...r,left};
     A.ok(!used.has(key(input)));used.add(key(input));
     A.ok(r.left.startsWith(left)&&left.length>history.length);
     A.equal(left===r.left,n===tail.length);
     points.push({input,n,original:n===tail.length});
   }
   rows.push({id:r.id,field:r.surface,across:cut>0,points});
 }
 A.deepEqual(rows.map(r=>[r.field,r.across,r.points.length]),
   [['body',false,8],['title',false,7],['body',true,6]]);
 const hash=sha(JSON.stringify(rows.map(r=>r.points.map(p=>key(p.input)))));
 A.equal(hash,'03cbe5f463cb78e996eee300e561a9c0b8058f55448c6be58896382b73d39678');
 return {rows,hash,pattern:protocol.factPattern};
}
// The original wire parser and scorer run unchanged. Collect stricter
// evidence for lifecycle events which the original guard did not require.
function auditedParse(sent,request,mode,before){
 A.ok(mode==='direct'||mode==='marked');A.equal(request.seq,1);
 const wire=parse(sent,request,mode,before);
 const matching=sent.filter(m=>m.op==='invalidate'&&m.session===request.session).length;
 const foreign=sent.some(m=>m.session!==request.session||
   (m.op==='suggest'&&(m.seq!==request.seq||m.start!==request.start)));
 const emitted=sent.some(m=>m.op==='suggest'&&(!!m.suffix||!!m.alternatives?.length));
 return {...wire,trace:{mode,matching,foreign,emitted,before,
   rejected:!!(wire.malformed||wire.late.length||wire.conflict)}};
}
function observation(p,c){
 A.ok(['pass','fail','inconclusive'].includes(c.result));
 const direct=c.before,marked=c.wire,d=direct.trace,m=marked.trace;
 A.equal(d.mode,'direct');A.equal(m.mode,'marked');
 A.equal(c.liveWithoutIntervention,direct.visible.length>0);
 // Every session starts at the same previous code point. An unusable or
 // unrelated wire event can never be counted as a successful withdrawal.
 const faults=[];
 if(d.foreign||d.rejected||d.matching||d.before!==0||d.emitted!==c.liveWithoutIntervention)faults.push('badDirect');
 if(m.foreign||m.rejected)faults.push('badMarked');
 if(m.matching!==1)faults.push('missingOrRepeatedSessionInvalidation');
 if(m.before!==0||m.emitted||marked.seen.length||marked.visible.length||c.observed.length||c.result==='fail')
   faults.push('offerDuringComposition');
 if(!faults.length)A.equal(c.result,c.liveWithoutIntervention?'pass':'inconclusive');
 return {offset:p.n,original:p.original,originalScorer:c.result,live:c.liveWithoutIntervention,
   primary:!!direct.primary,menuSize:direct.menu.length,
   invalidations:m.matching,emittedWhileMarked:m.emitted,faults};
}
async function collect(config,experiment,work){
 const isolated=remote({...config,experiment},auditedParse),records=[];
 const pattern=new RegExp(work.pattern,'u');
 try{
   for(const row of work.rows){
     const points=[];
     for(const p of row.points){
       // control opens two independent editors using exactly the same field.
       const c=await control(isolated,p.input,pattern);
       A.ok(!isolated.evidence.invalid);
       points.push(observation(p,c));
     }
     records.push({id:row.id,field:row.field,across:row.across,points});
   }
 }finally{await isolated.finish()}
 const v=isolated.evidence;
 A.deepEqual([v.sessions,v.steps,v.readbacks,v.embedded],[42,42,84,lock.embedded]);
 return {experiment,records,isolation:v};
}
function compare(off,on){
 A.equal(off.experiment,false);A.equal(on.experiment,true);
 A.deepEqual(off.records.map(r=>r.id),first.each.inconclusive);
 A.deepEqual(on.records.map(r=>r.id),first.each.inconclusive);
 return off.records.map((a,i)=>{
   const b=on.records[i],points=[...a.points,...b.points];
   A.deepEqual([a.id,a.field,a.across,a.points.length],[b.id,b.field,b.across,b.points.length]);
   const each=[a,b].map(r=>{
     A.equal(r.points.filter(p=>p.original).length,1);A.ok(r.points.at(-1).original);
     return {anchor:r.points.at(-1).originalScorer,
       eligible:r.points.filter(p=>!p.original&&p.live).map(p=>p.offset)};
   });
   const shared=each[0].eligible.filter(n=>each[1].eligible.includes(n));
   const failed=points.some(p=>p.faults.length||p.originalScorer==='fail');
   const reproduced=each.every(r=>r.anchor==='inconclusive');
   // No positive from another case or arm can compensate for a silent control.
   const outcome=failed?'fail':!reproduced?'drift':shared.length?'supported':'inconclusive';
   return {id:a.id,stable:each[0],experiment:each[1],shared,reproduced,outcome};
 });
}
function code(rows){
 if(rows.some(r=>r.outcome==='fail'))return 1;
 return rows.every(r=>r.outcome==='supported')?0:3;
}
let stage='locked fields';
async function run(){
 hosted();process.umask(0o077);
 const work=plan();
 const runtime=JSON.parse(fs.readFileSync(path.join(e.RUNNER_TEMP,'mac-pair-runtime.json'),'utf8'));
 const image=allowed(runtime.image),scratch=fs.mkdtempSync(path.join(e.RUNNER_TEMP,'ime-evidence-'));
 const config={image,unit:path.join(scratch,'unit'),driver:path.join(scratch,'driver')};
 try{
   stage='source and offline preflight';extract(config.unit,config.driver);probe(config);
   stage='stable controls';const stable=await collect(config,false,work);
   stage='experiment controls';const experiment=await collect(config,true,work);
   stage='evidence';const rows=compare(stable,experiment);
   const output={first,lock,hashes,runtime,sameRuntimeTar:runtime.runtimeTar===first.runtimeTar,
     workflow:{run:e.GITHUB_RUN_ID,attempt:e.GITHUB_RUN_ATTEMPT,commit:e.GITHUB_SHA},
     scope:'Additional controls only. Original results unchanged. Simulated compositionstart, no real IME.',
     planSha256:work.hash,rows,stable,experiment};
   fs.writeFileSync(path.join(e.RUNNER_TEMP,'mac-ime-evidence.json'),JSON.stringify(output,null,2)+'\n',{flag:'wx',mode:0o600});
   const summary=['### Additional marked-text controls','',
     'Original results remain 23 passed and 3 inconclusive per arm. Offsets start at 1 in the current paragraph.',
     '','|Case|Original off / on|Earlier live off|Earlier live on|Shared live offsets|Supplement|',
     '|---|---|---|---|---|---|'];
   const list=values=>values.join(', ')||'none';
   for(const r of rows)summary.push(['',r.id,r.stable.anchor+' / '+r.experiment.anchor,
      list(r.stable.eligible),list(r.experiment.eligible),list(r.shared),r.outcome,''].join('|'));
   fs.appendFileSync(e.GITHUB_STEP_SUMMARY,summary.join('\n')+'\n\n'+output.scope+'\n');
   return code(rows);
 }finally{fs.rmSync(scratch,{recursive:true,force:true})}
}
if(require.main===module)run().then(rc=>{process.exitCode=rc}).catch(()=>{
 console.error('IME review stopped during '+stage+'.');process.exitCode=2;
});
module.exports={plan,auditedParse,observation,compare,code};
