'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {evaluate,report}=require('./acceptance.cjs');
const {html}=require('./report.cjs');

const repo=path.resolve(__dirname,'../..');
const startedAt=new Date().toISOString(),start=performance.now();
const meta={startedAt,platform:process.platform+' '+os.release()+' '+process.arch,node:'Node '+process.versions.node};
const blocked=reason=>({status:'blocked',reason,completed:0});

function run(work){
 // Only the generated child receives the local vault paths. No inherited
 // NODE_OPTIONS, Keychain access, signing commands or account input.
 const env={PATH:'/usr/bin:/bin:/usr/sbin:/sbin',HOME:work,CFFIXED_USER_HOME:work,
  TMPDIR:work,LANG:'en_US.UTF-8',GIT_OPTIONAL_LOCKS:'0'};
 if(process.env.DEVELOPER_DIR)env.DEVELOPER_DIR=process.env.DEVELOPER_DIR;
 const invoke=(cmd,args,timeout=12000)=>spawnSync(cmd,args,{
  cwd:repo,encoding:'utf8',env,timeout,stdio:['ignore','pipe','pipe'],maxBuffer:2*1024*1024
 });
 if(invoke('/usr/bin/xcode-select',['-p']).status!==0||
    invoke('/usr/bin/xcrun',['--find','swiftc']).status!==0)
  return blocked('没有可用的 Swift 编译工具。请在已有 Mac 开发环境中复跑。');
 const version=invoke('/usr/bin/xcrun',['swiftc','--version']);
 const match=version.stdout?.match(/Swift version ([0-9.]+)/);
 if(!match||version.status!==0)return blocked('无法确认 Swift 编译工具版本，本次未运行。');
 meta.swift='Swift '+match[1];
 const mac=invoke('/usr/bin/sw_vers',['-productVersion']).stdout?.trim();
 if(/^[\d.]+$/.test(mac||''))meta.platform='macOS '+mac+' '+(process.arch==='arm64'?'Apple 芯片':'Intel');
 if(fs.existsSync(path.join(repo,'.git'))){
  const rev=invoke('/usr/bin/git',['rev-parse','HEAD']).stdout?.trim();
  const files=invoke('/usr/bin/git',['status','--porcelain','--','tests/personal-sync','script/LA05-Check.command',
   'packaging/VaultStore.swift','packaging/PersonalSyncVault.swift','src']);
  if(/^[a-f0-9]{40}$/.test(rev||'')){meta.revision=rev;meta.dirty=files.status!==0||!!files.stdout}
 }else if(fs.existsSync(path.join(repo,'LA05-REVISION'))){
  const ref=fs.readFileSync(path.join(repo,'LA05-REVISION'),'utf8').trim();
  if(/^[a-f0-9]{40}$/.test(ref))meta.revision=ref;
 }
 const binary=path.join(work,'local-pair');
 console.log('正在临时目录编译验证程序。只使用合成资料。');
 const build=invoke('/usr/bin/xcrun',['swiftc','-parse-as-library','-strict-concurrency=complete',
  '-warnings-as-errors','-target',(process.arch==='x64'?'x86_64':'arm64')+'-apple-macos11.0','-module-cache-path',path.join(work,'modules'),
  'packaging/VaultStore.swift','packaging/PersonalSyncVault.swift','tests/personal-sync/LocalPair.swift',
  '-o',binary],120000);
 if(build.status!==0){
  const loc=build.stderr?.match(/\b(?:LocalPair|VaultStore|PersonalSyncVault)\.swift:\d+:\d+/)?.[0];
  return blocked(build.error?.code==='ETIMEDOUT'?'编译超时，未开始同步演练。':
   '编译未通过。请检查测试源码和 Swift 工具链。'+(loc?'首处位置为 '+loc+'。':''));
 }
 console.log('正在验证两个隔离库的写入、恢复与冲突处理。');
 env.LA05_PAIR_BIN=binary;
 const pair=invoke(process.execPath,['--test','--test-timeout=25000','--test-reporter=tap',
  'tests/personal-sync/directory.cjs'],32000);
 return evaluate(pair);
}

function main(){
 process.umask(0o077);
 if(process.platform!=='darwin'||!['arm64','x64'].includes(process.arch)){
  console.error('本机演练未运行。该命令需要 macOS 和现有的 Swift 工具链。');
  return 2;
 }
 const folder=fs.mkdtempSync('/private/tmp/LA05-report-');
 const work=fs.mkdtempSync('/private/tmp/LA05-build-');
 let outcome;
 try{outcome=run(work)}
 catch{outcome=blocked('本地准备或读取回执失败，请检查工具目录和临时空间。')}
 finally{
  try{fs.rmSync(work,{force:true,recursive:true})}
  catch{outcome=blocked('测试临时目录清理失败，本次结果待复核。')}
 }
 meta.durationMs=Math.round(performance.now()-start);
 const data=report(meta,outcome);
 const write=(name,text)=>fs.writeFileSync(path.join(folder,name),text,{flag:'wx',mode:0o600});
 write('result.json',JSON.stringify(data,null,2)+'\n');
 write('report.html',html(data));
 for(const row of data.checks){
  const state={passed:'通过',failed:'未通过',unverified:'未验证'}[row.result];
  console.log('['+state+'] '+row.title);
 }
 console.log('\n本机演练 '+data.completed+'/'+data.total+' 个检查点通过。'+data.reason);
 if(data.status!=='passed')console.log('真实双 Mac 和 iCloud 传输仍待验证。');
 console.log('中文报告  '+path.join(folder,'report.html'));
 console.log('结构结果  '+path.join(folder,'result.json'));
 return {passed:0,failed:1,blocked:2}[data.status];
}
try{process.exitCode=main()}
catch{console.error('未能保存完整回执，请检查本机临时目录。结果待复核。');process.exitCode=2}
