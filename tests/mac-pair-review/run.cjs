'use strict';
// Host-only orchestration. The application runs solely in disposable offline
// containers. Never evaluate archive code in the process which holds answers.
const fs=require('node:fs'),path=require('node:path'),A=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {sha,parse}=require('./bridge.cjs');
const {hashes,verify,load,driver}=require('./fixture.cjs');
const lock=require('./lock.json'),{remote,allowed,probe}=require('./transport.cjs');
const {prep,query,control,breakdown,controlSummary}=require('./measure.cjs');
const {pair}=require('./paired.cjs');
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
 A.equal(revision('show','-s','--format=%P','HEAD'),lock.candidate);
 A.equal(revision('rev-parse',lock.candidate+'^{tree}'),lock.tree);
 const changed=git('diff','--name-only','--no-renames','-z',lock.candidate,'HEAD').toString().split('\0').filter(Boolean);
 A.ok(changed.includes('tests/mac-pair-review/cases.json'));
 A.ok(changed.every(p=>p==='.github/workflows/mac-pair-review.yml'||/^tests\/mac-pair-review\/[a-z0-9-]+\.(json|py|cjs)$/.test(p)));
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
async function arm(config,experiment,bank,base){
 const isolated=remote({...config,experiment},parse),results=[],controls=[];
 const pattern=new RegExp(bank.protocol.factPattern,'u');
 try{
   for(const row of bank.positive){
     results.push(await query(isolated,row,pattern));A.ok(!isolated.evidence.invalid);
   }
   await isolated.finish();
   for(const row of bank.guards){
     controls.push(await control(isolated,row,pattern));A.ok(!isolated.evidence.invalid);
   }
 }finally{await isolated.finish()}
 const v=isolated.evidence;
 A.deepEqual([v.sessions,v.steps,v.readbacks,v.embedded],[88,139,278,lock.embedded]);
 const stats=breakdown(results),guardStats=controlSummary(controls);
 A.deepEqual([stats.anchor.opportunities,stats.all.opportunities,guardStats.total],[52,103,26]);
 const meta={...base,arm:experiment?'experiment':'stable',isolated:v};
 const instrumentValid=!stats.all.counts.queryFailures&&!guardStats.invalid;
 return {meta,instrumentValid,results,controls,stats,guardStats};
}
function reduced(report){
 const {meta,stats,guardStats}=report;
 // No prompts, reference answers or candidate-generated text in output.
 const points=report.results.map(r=>({id:r.id,positions:r.points.map(p=>Object.keys(p.flags).filter(k=>p.flags[k]))}));
 const diagnostics=report.controls.map(r=>({id:r.id,status:r.result}));
 return {meta,stats,guardStats,points,diagnostics};
}
let stage='environment and frozen hashes';
async function run(){
 hosted();verify();process.umask(0o077);
 const protocol=JSON.parse(load('protocol.json'));
 const bank={protocol,...prep(JSON.parse(load('cases.json')),protocol)};
 const runtime=JSON.parse(fs.readFileSync(path.join(e.RUNNER_TEMP,'mac-pair-runtime.json'),'utf8'));
 const image=allowed(runtime.image),scratch=fs.mkdtempSync(path.join(e.RUNNER_TEMP,'review-'));
 const config={unit:path.join(scratch,'unit'),driver:path.join(scratch,'driver'),image};
 try{
   stage='locked candidate and fixture';
   extract(config.unit,config.driver);
   stage='offline Docker, Node and Python preflight';
   probe(config);console.log('Offline runtime and read-only mount preflight passed.');
   const base={revision:lock.candidate,tree:lock.tree,host:lock.host,controlCommit:e.GITHUB_SHA,
     manifest:lock.manifest,adapter:lock.adapter,hashes,image,workflow:{run:e.GITHUB_RUN_ID,attempt:e.GITHUB_RUN_ATTEMPT}};
   stage='stable arm';const off=await arm(config,false,bank,base);
   console.log('Completed stable arm.');stage='experimental arm';
   const on=await arm(config,true,bank,base);stage='paired report';
   const output={runtime,scope:'Simulated native form wire only. No actual IME, model, latency, app screen or user acceptance.',
     paired:pair(off,on),stable:reduced(off),experiment:reduced(on)};
   fs.writeFileSync(path.join(e.RUNNER_TEMP,'mac-pair-results.json'),JSON.stringify(output,null,2)+'\n',{flag:'wx',mode:0o600});
   const summary=['### Native form completion review','',
    '|Mode|Positions|Offered|Tab full|Menu top 3 full|Tab abstention|Unsupported Tab|Fact risks|',
    '|---|---:|---:|---:|---:|---:|---:|---:|'];
   for(const r of [off,on])for(const type of ['anchor','all']){
     const z=r.stats[type],p=z.counts;
     summary.push(['',r.meta.arm,z.opportunities,p.coverage,p.primaryFull,p.top3Full,p.tabAbstention,
       p.primaryUnsupported,p.factualRisk,''].join('|'));
   }
   fs.appendFileSync(e.GITHUB_STEP_SUMMARY,summary.join('\n')+'\n\n'+output.scope+'\n');
   if(off.guardStats.fail||on.guardStats.fail)return 1;
   return off.guardStats.inconclusive||on.guardStats.inconclusive?3:0;
 }finally{fs.rmSync(scratch,{recursive:true,force:true})}
}
if(require.main===module)run().then(rc=>{process.exitCode=rc}).catch(()=>{
 console.error('Review stopped during '+stage+'.');process.exitCode=2;
});
