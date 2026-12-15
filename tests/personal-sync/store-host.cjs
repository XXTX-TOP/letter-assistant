'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn,spawnSync,execFileSync}=require('node:child_process');
const {createInterface}=require('node:readline');
const {randomUUID}=require('node:crypto');
const {sha}=require('./fixtures.cjs');
const repo=path.resolve(__dirname,'../..');
const base='373eec84e3ffbe669d55332514deb1c85c12a732';
const hashes={
 StorePersonalBridge:'1c907cd4bbbe47be8014a221551cf6399664619beaf0b189ddde71ce4f5d599d',
 StorePersonalFolders:'0d64ef8a6f467e06c8e6c1ac97c711a1d77fb2587ee7ccdbc6666ac6b7198404',
 StoreFolderAccess:'084a738a7594b6aca8c557bc4de9dcfd684c8ab17c58d80662e1ab907ebef779',
 VaultStore:'eef61f4398964904c389c650e2a992ec578b7c3e9b57b595c7ebb68a4798f70c'
};
// The newer pair must be supplied together. Do not substitute an unverified
// file, or silently fall back to the old host after a failed comparison.
const roles={
 StorePersonalFolders:'a866e3432d4cabb0db31b8311152c3947e191cb93538a02f748a0c1cfe243ae3',
 StoreFolderAccess:'52439ee69d79b5bd20e92bcbd0c7eda70126d3cbe1c30fde6d62a3ac3e6991de'
};
// A separate, explicit fixture for retained modification dates. A source
// directory change alone must never opt the earlier tests into this profile.
const retained={...roles,
 StoreFolderAccess:'7f9b9fd223542bb6fd427af8bbeed0f7743a57f91c8fdb011ab6b54d79e50d85'
};
const roleDir=process.env.LA05_STORE_ROLES;
function compile(dir,env,pins){
 const host=process.env.LA05_STORE_SWIFT||path.join(repo,'packaging'),tool=path.join(dir,'contract');
 assert.ok(path.isAbsolute(host));
 const sources=Object.entries(hashes).map(([unit,hash])=>{
  const file=unit+'.swift',fromBase=['StoreFolderAccess','VaultStore'].includes(unit);
  const paired=roleDir!==undefined&&Object.hasOwn(pins,unit);
  if(paired)assert.ok(path.isAbsolute(roleDir),'请提供目录隔离源码的绝对路径');
  const bytes=paired?fs.readFileSync(path.join(roleDir,file)):
   fromBase&&fs.existsSync(path.join(repo,'.git'))?
    execFileSync('/usr/bin/git',['show',base+':packaging/'+file],{cwd:repo}):fs.readFileSync(path.join(host,file));
  assert.equal(sha(bytes),paired?pins[unit]:hash,file+' 与指定版本的源码摘要不符');
  const out=path.join(dir,file);fs.writeFileSync(out,bytes,{flag:'wx'});return out;
 });
 sources.push(path.join(repo,'packaging','PersonalSyncVault.swift'),path.join(__dirname,'HostContract.swift'));
 const arch=process.arch==='arm64'?'arm64':'x86_64';
 const compiler=spawnSync('/usr/bin/swiftc',['-parse-as-library','-target',arch+'-apple-macos11.0',
  '-D','MAC_APP_STORE','-D','LA05_CONTRACT_TEST','-strict-concurrency=complete',
  '-module-cache-path',path.join(dir,'swift-cache'),...sources,'-o',tool],
 {env,cwd:dir,timeout:110000,encoding:'utf8'});
 if(compiler.status!==0)throw Error(compiler.stderr?.slice(-1900)||'无法编译隔离的原生契约检查');
 return tool;
}
async function withHost(check,profile){
 assert.equal(process.platform,'darwin','需要隔离的 Mac 命令行环境');
 if(profile!==undefined){
  assert.equal(profile,'b3d57cb');
  assert.ok(roleDir,'请提供 b3d57cb 对应的目录契约');
 }
 const dir=fs.mkdtempSync('/private/tmp/la05-contract-');
 const env={PATH:'/usr/bin:/bin:/usr/sbin:/sbin',HOME:dir,CFFIXED_USER_HOME:dir,TMPDIR:dir,
  LANG:'en_US.UTF-8',LA05_FIXTURE:dir};
 const folder=path.join(dir,'selected','文书助手个人资料');
 let result;
 try{
  const cli=compile(dir,env,profile?retained:roles),secret=randomUUID(),operations={};
  function start(){
   const child=spawn(cli,[],{env,cwd:dir,timeout:22000,stdio:['pipe','pipe','inherit']});
   const done=new Promise((resolve,reject)=>{
    child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));
   });
   const stream=createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
   child.stdin.write(secret+'\n');
   return {child,stream,done};
  }
  let current=start(),tail=Promise.resolve();
  function postMessage(m){
   const line=JSON.stringify(m),target=current;
   operations[m.op]=(operations[m.op]||0)+1;
   const run=tail.then(async()=>{
    assert.ok(target&&current===target,'旧进程的请求过期');
    target.child.stdin.write(line+'\n');
    const next=await target.stream.next();
    assert.ok(!next.done,'测试进程提前终止');
    return JSON.parse(next.value);
   });
   tail=run.catch(()=>{});return run;
  }
  async function restart(){
   await tail;
   const {child,done}=current;
   // Only a handle returned by this test, with this private executable.
   // No PID lookup, signal by name, shell, or shared application.
   assert.equal(child.spawnfile,cli);assert.equal(fs.realpathSync(cli),cli);
   assert.match(cli,/^\/private\/tmp\/la05-contract-[a-zA-Z0-9]{6}\/contract$/);
   assert.deepEqual(child.spawnargs,[cli]);
   assert.ok(child.exitCode===null&&child.signalCode===null);
   assert.ok(child.kill('SIGKILL'));current=null;
   assert.deepEqual(await done,{code:null,signal:'SIGKILL'});
   current=start();
  }
  try{result=await check({postMessage,operations,folder,restart})}
  finally{
   await tail;
   if(current){
    current.child.stdin.end();
    assert.deepEqual(await current.done,{code:0,signal:null},'原生契约进程未正常退出');
   }
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 assert.equal(fs.existsSync(dir),false);
 return {...result,folders:profile||(roleDir?'4c553ff':'b8b3aff'),removed:true};
}
module.exports={withHost};
