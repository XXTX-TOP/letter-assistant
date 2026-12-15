'use strict';
// Narrow test harness, not an application launcher. Only an existing standalone
// chrome-headless-shell is allowed. No desktop Chrome, user profile or network.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {channel}=require('node:diagnostics_channel'),{once}=require('node:events');
const {sha}=require('./fixtures.cjs');
const root=path.resolve(__dirname,'../..');
const previous='4833070c7deec52d2c28d021965764d44173bd37';
const names=['layout','font-library','marks','letter','rectification','maintenance','request','daily',
 'contract-text','contract','contract-print','resident','interview','assessment','forms','forms-layout',
 'catalog','project','register','filing','template-preset','personal-content','personal-journal','personal-sync','personal-drive'];
function sources(old=false,word=false){
 const read=name=>fs.readFileSync(path.join(root,'src',name),'utf8');
 const parts=names.slice();
 if(word)parts.push('docx','word-archive','word-provenance','word-sections','word-style','word-forms','word-source','word-template');
 return parts.map(key=>{
  if(old&&key.startsWith('personal-')){
   const archived=path.join(root,'legacy',previous,key+'.js');
   if(!fs.existsSync(path.join(root,'.git'))&&fs.existsSync(archived))return fs.readFileSync(archived,'utf8');
   return execFileSync('git',['show',previous+':src/'+key+'.js'],{cwd:root,encoding:'utf8'});
  }
  return read(key+'.js');
 }).join('\n').replace("JSON.parse('%%FACES%%')",()=>read('faces.json'))
  .replace("'%%PRINT_RULES%%'",()=>read('print-rules.json'))
  .replace("'%%WORD_FIELDS%%'",()=>read('word-fields.json'))+'\nconst validDraft=validateDraft;\n';
}

function environment(){
 const shell=process.env.LA05_SHELL;
 if(!shell||!path.isAbsolute(shell)||!/^chrome-headless-shell(?:\.exe)?$/.test(path.basename(fs.realpathSync(shell))))
  throw Error('请指定已有的独立无头程序 LA05_SHELL。拒绝使用桌面浏览器。');
 fs.accessSync(shell,fs.constants.X_OK);
 const {chromium}=require('playwright-core');
 const dir=fs.mkdtempSync(path.join(fs.realpathSync(require('node:os').tmpdir()),'la05-restart-'));
 const origin='https://la05-test.invalid/';
 const env={HOME:dir,CFFIXED_USER_HOME:dir,TMPDIR:dir,PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'};
 let opened=false,generations=0,forced=0,version='';
 async function processRun({old=false,word=false,probe,invoke,interrupt=false,session=false},body){
  assert.equal(opened,false);
  const profile=path.join(dir,'profile');
  // Capture only child handles created by this call. Never look up or signal
  // an external PID, a desktop browser, a helper or an existing profile.
  const children=[],spawnEvent=channel('child_process');
  const capture=event=>children.push(event.process);
  if(interrupt)spawnEvent.subscribe(capture);
  let context;
  try{context=await chromium.launchPersistentContext(profile,{
   executablePath:shell,headless:true,chromiumSandbox:true,env,offline:true,permissions:[],
   acceptDownloads:false,serviceWorkers:'block',timeout:12000,
   args:['--disable-background-networking','--disable-component-update','--disable-sync',
    '--disable-breakpad','--disable-crash-reporter','--host-resolver-rules=MAP * ~NOTFOUND']
  })}finally{if(interrupt)spawnEvent.unsubscribe(capture)}
  opened=true;
  const browser=context.browser();
  let timer,disconnected=false,requests=0,killed=false;
  try{
   version=browser.version();generations++;
   browser.once('disconnected',()=>{disconnected=true});
   await context.route('**/*',r=>{
    if(r.request().url()!==origin)return r.abort();
    requests++;
    return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8><title>LA05 isolated test</title>'});
   });
   const page=context.pages()[0]||await context.newPage();
   if(invoke)await page.exposeFunction('fixtureStore',invoke);
   await page.goto(origin,{timeout:5000});
   assert.equal(requests,1);
   const glue=session?[session==='local'?'':require('./store-adapter.cjs').toString(),
    fs.readFileSync(path.join(root,'src/personal-session.js'),'utf8'),
    fs.readFileSync(path.join(__dirname,'wiring-example.js'),'utf8')]:[];
   const code=[sources(old,word),...glue,...['restart-api.js',probe].map(file=>
    fs.readFileSync(path.join(__dirname,file),'utf8'))].join('\n');
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message.slice(0,180)));
   await page.addScriptTag({content:'(()=>{\n'+code+'\n})();'});
   assert.deepEqual(errors,[]);
   const result=await Promise.race([body(page),new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error('测试断点未到达')),15000);
   })]);
   assert.deepEqual(errors,[]);
   if(interrupt){
    const targets=children.filter(p=>p.spawnfile===shell&&p.spawnargs.includes('--user-data-dir='+profile)
     &&p.spawnargs.includes('--remote-debugging-pipe')&&p.exitCode===null&&p.signalCode===null);
    assert.equal(targets.length,1,'无法唯一识别本次新建的无头子进程，拒绝中断');
    const target=targets[0],exit=once(target,'exit'),lost=once(browser,'disconnected');
    assert.equal(target.kill('SIGKILL'),true);
    const [[code,signal]]=await Promise.all([exit,lost]);
    assert.equal(code,null);assert.equal(signal,'SIGKILL');
    killed=true;forced++;
   }
   return result;
  }finally{
   clearTimeout(timer);
   if(!killed)await context.close();
   if(!disconnected&&browser.isConnected())await browser.close();
   assert.equal(browser.isConnected(),false);
   opened=false;
  }
 }
 function finish(){
  assert.equal(opened,false);
  fs.rmSync(dir,{recursive:true,force:true});
  return {version,generations,forced,removed:!fs.existsSync(dir)};
 }
 return {dir,processRun,finish};
}

// The synthetic remote is a directory of digest-checked blobs, not iCloud.
// Each operation starts from disk. The parent retains no browser journal.
function replica(dir,scope){
 assert.match(scope,/^[a-f0-9]{64}$/);
 const folder=path.join(dir,scope);
 fs.mkdirSync(folder,{recursive:true,mode:0o700});
 const entry=(key,index)=>{
  assert.match(key,/^[a-f0-9]{64}$/);
  return path.join(folder,key+(index?'.index':'.data'));
 };
 const counts={attempts:0,manifests:0};
 async function list(){
  return {reset:true,cursor:'1',removed:[],added:fs.readdirSync(folder)
   .filter(n=>n.endsWith('.index')).map(n=>n.slice(0,-6))};
 }
 async function put(key,blob,index){
  const data=Buffer.from(await blob.arrayBuffer());assert.equal(sha(data),key);
  const token=index?sha(scope+key):key,file=entry(token,index);
  counts.attempts++;if(index)counts.manifests++;
  if(fs.existsSync(file))assert.ok(fs.readFileSync(file).equals(data));
  else fs.writeFileSync(file,data,{flag:'wx',mode:0o600,flush:true});
  return token;
 }
 async function read(token,index){return new Blob([fs.readFileSync(entry(token,index))])}
 async function invoke(op,token,index,base64){
  if(op==='list')return list();
  if(op==='put')return put(token,new Blob([Buffer.from(base64,'base64')]),index);
  assert.equal(op,'read');return fs.readFileSync(entry(token,index)).toString('base64');
 }
 return {scope,counts,list,put,read,invoke};
}
module.exports={environment,replica,previous};
