'use strict';
// Pinned, shipping QuickJS engine. Exclude Win32 UI, file lock, registry
// and message pump. Commands and input shape are the production protocol.
require('../hosted-only.cjs');
const {execFileSync}=require('node:child_process');
const {writeFileSync,mkdtempSync}=require('node:fs');
const {tmpdir}=require('node:os'),{join}=require('node:path');
const dir=mkdtempSync(join(tmpdir(),'protocol-'));
const pre=join(dir,'env.js'),test=join(dir,'test.js');
const body=String.raw`
(()=>{
 const input=[];
 for(const stem of ['','关于','需','检查','核实','排查','现场检查'])
  for(const ch of '水电门窗墙管阀泵井线')input.push(JSON.stringify({prefix:stem+ch}));
 for(const p of ['消','系统管','变频恒压供水','中央控制','账号需水','姓名需水','底坑积水，需电梯','集水井现场检查水','水表','工程开工前，烦请协助核实'])input.push(JSON.stringify({prefix:p}));
 nativeRequest('init','工作联系函');nativeRequest('set',JSON.stringify({body:'合成原稿。'}));
 const before=nativeRequest('draft','');
 function query(s,batch){
  emitted=[];
  if(batch){nativeRequest('completionWithLearning',s);return 1}
  nativeRequest('completion',s);
  if(emitted[0]?.[1]==='word'){nativeRequest('completionLearningRows',s);return 2}
  return 1;
 }
 function block(batch,n){
  const t=now();let calls=0,records=0;
  for(let i=0;i<n;i++)for(const s of input){
   calls+=query(s,batch);records+=emitted.length;
  }
  const ms=now()-t;
  if(nativeRequest('draft','')!==before)throw Error('draft changed');
  return {ms,calls,records,queries:n*input.length};
 }
 const first=[];
 for(const s of input){
  query(s,false);
  const m=JSON.stringify(emitted);
  if(batch){
   query(s,true);if(m!==JSON.stringify(emitted))throw Error('output mismatch');
  }
  first.push(m);
 }
 print('DIGEST '+JSON.stringify(first));
 block(batch,3);
 for(let i=0;i<4;i++)print('BLOCK '+JSON.stringify(block(batch,15)));
})();
`;
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
let digest;
for(let i=0;i<6;i++){
 for(const mode of i%2?['fixed','joint']:['joint','fixed']){
  writeFileSync(pre,'var emitted=[];globalThis.__emit=(...a)=>emitted.push(a.map(String));var batch='+(mode==='fixed')+';');
  writeFileSync(test,body);
  const logs=execFileSync(process.argv[2],[pre,mode+'/dist/windows-native/shared.js',test],{encoding:'utf8'}).trim().split('\n');
  assert.match(logs[0],/^DIGEST /);
  const actual=createHash('sha256').update(logs.shift()).digest('hex');
  digest??=actual;assert.equal(actual,digest);
  assert.equal(logs.length,4);
  console.log('WIN '+JSON.stringify({mode,round:i,digest,blocks:logs.map(s=>JSON.parse(s.slice(6)))}));
 }
}
