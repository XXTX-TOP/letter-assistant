'use strict';
// Synthetic control plane and actual original PDF handler filesystem contract.
// Real external DTK fixture is a separate optional private test, not CI proof.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events'),Module=require('node:module');
const adapter=require('../../packaging/linux/dtk-pdf-dialog.cjs');
const nonce='0123456789abcdef0123456789abcdef',other='a'.repeat(32),root='letterapp://editor/index.html';
const env={LETTER_DTK_PDF_CHOOSER:'1',XDG_CURRENT_DESKTOP:'DDE',XDG_SESSION_TYPE:'x11',DISPLAY:':9',LD_PRELOAD:'bad',QT_PLUGIN_PATH:'bad'};
const m={arch:'x86_64',dtkBuild:84347904,dtkRuntime:84347904,major:'23',qt:'5.15.15',sha256:'a'.repeat(64),verifiedSession:'dde-x11-transient-v1',version:1};
const canonical=o=>Buffer.from(JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]]))));
const probe={code:0,stdout:canonical({arch:m.arch,dtkBuild:m.dtkBuild,dtkRuntime:m.dtkRuntime,qt:m.qt,version:1})};
const accepted=p=>({code:0,stdout:canonical({filePath:p,nonce,status:'accepted',version:1})});
const canceled={code:0,stdout:canonical({nonce,status:'canceled',version:1})};
function makeWindow(){
 const win=new EventEmitter(),view=new EventEmitter();let destroyed=false;
 win.isDestroyed=()=>destroyed;win.getNativeWindowHandle=()=>Buffer.from([1,0,0,0,0,0,0,0]);win.webContents=view;
 win.destroy=()=>{destroyed=true;win.emit('closed')};view.isCrashed=()=>false;view.getURL=()=>root;view.mainFrame={url:root};view.current=true;
 view.executeJavaScript=async()=>view.current;view.printToPDF=async()=>Buffer.from('%PDF-synthetic\n%%EOF');
 return win;
}
function builder(overrides={}){
 return adapter.createChooser({env,platform:'linux',arch:'x64',readOS:async()=>'ID=deepin\nVERSION_ID="23"\n',check:async()=>m,run:async(flag)=>flag==='--probe'?probe:canceled,nonce:()=>nonce,...overrides});
}
function options(dir){return {title:'另存 A4 PDF（请使用新文件名）',defaultPath:path.join(dir,'文书.pdf'),filters:[{name:'PDF',extensions:['pdf']}],properties:['showOverwriteConfirmation']}}
async function contract(dir){
 const win=makeWindow(),opt=options(dir),ordinaryResult={canceled:true};let fallback=0,dispatch=0;
 const ordinary=async(parent,op)=>{assert.equal(parent,win);assert.deepEqual(op,opt);fallback++;return ordinaryResult};
 assert.deepEqual(adapter.desktop(env,'ID=deepin\nVERSION_ID=23','x64'),{major:'23',arch:'x86_64'});
 assert.deepEqual(adapter.desktop({...env,XDG_CURRENT_DESKTOP:'GNOME:DDE'},'ID=deepin\nVERSION_ID=25','x64'),{major:'25',arch:'x86_64'});
 const cases=[
  {env:{}},
  {env:{...env,XDG_SESSION_TYPE:'wayland'}},
  {env:{...env,XDG_CURRENT_DESKTOP:'GNOME'}},
  {env:{...env,XDG_CURRENT_DESKTOP:'DDE:UKUI'}},
  {env:{...env,DESKTOP_SESSION:'ukui'}},
  {env:{...env,XDG_SESSION_DESKTOP:'ukui-wayland'}},
  {readOS:async()=>'ID=debian\nVERSION_ID=13'},
  {arch:'loong64'},
  {check:async()=>null},
  {check:async()=>({...m,verifiedSession:'unverified'})},
  {run:async()=>({code:1,stdout:Buffer.alloc(0)})},
  {run:async()=>({code:0,stdout:canonical({arch:m.arch,dtkBuild:m.dtkBuild,dtkRuntime:m.dtkRuntime,qt:'5.12.0',version:1})})}
 ];
 for(const item of cases)assert.deepEqual(await builder(item)(win,opt,ordinary,async()=>true),ordinaryResult);
 assert.equal(fallback,cases.length);
 const active=builder({run:async(flag,body,clean,time)=>{
  assert(!('LD_PRELOAD'in clean));assert(!('QT_PLUGIN_PATH'in clean));
  if(flag==='--probe'){assert.equal(body,null);assert.equal(time,5000);return probe}
  assert.equal(flag,'--choose-pdf');assert.equal(time,180000);
  assert.deepEqual(JSON.parse(body),{defaultPath:opt.defaultPath,nonce,parentXid:'1',version:1});dispatch++;return accepted(path.join(dir,'approved.pdf'));
 }});
 assert.deepEqual(await active(win,opt,ordinary,async()=>true),{canceled:false,filePath:path.join(dir,'approved.pdf')});assert.equal(dispatch,1);
 assert.deepEqual(await active(win,opt,ordinary,async()=>false),{changed:true});assert.equal(dispatch,1);
 assert.deepEqual(await builder()(win,opt,ordinary,async()=>true),{canceled:true});assert.equal(fallback,cases.length);
 for(const bad of [{code:0,stdout:canonical({status:'accepted',filePath:path.join(dir,'approved.pdf'),nonce:other,version:1})},
  {code:0,stdout:canonical({status:'accepted',filePath:'relative.pdf',nonce,version:1})},{code:0,stdout:canonical({status:'accepted',filePath:'/tmp/x.docx',nonce,version:1})},{code:1,stdout:Buffer.alloc(0)},{code:0,stdout:Buffer.alloc(8193,1)}]){
  await assert.rejects(builder({run:async(f)=>f==='--probe'?probe:bad})(win,opt,ordinary,async()=>true));
 }
 await assert.rejects(builder({run:async(f)=>{if(f==='--probe')return probe;throw Error('dialog-timeout')}})(win,opt,ordinary,async()=>true));
 assert.equal(fallback,cases.length,'no fallback after helper dispatch');
 const dead=makeWindow();
 const stopping=builder({run:async(f,body,clean,time,signal)=>{if(f==='--probe')return probe;dead.destroy();assert(signal.aborted);return accepted(path.join(dir,'approved.pdf'))}});
 assert.deepEqual(await stopping(dead,opt,async()=>{throw Error('no fallback')},async()=>true),{canceled:true});
 console.log('PASS adapter: default/Wayland/non-DDE/mixed DDE+UKUI/unknown ABI/fail-before-show fallback, nonce/path/bounds/timeout/stale/close rejection, cancel no second dialog');
}
async function boundedRunner(){
 function fake(perform){
  const life={killed:false,started:false};
  const run=adapter.createRunner((binary,args,opt)=>{
   assert.equal(binary,'/usr/libexec/letter-assistant-dtk5/choose-pdf');assert.deepEqual(args,['--choose-pdf']);assert.equal(opt.shell,false);
   const child=new EventEmitter();child.killed=false;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdin=new EventEmitter();
   child.kill=signal=>{assert.equal(signal,'SIGKILL');child.killed=true;life.killed=true;return true};
   child.stdin.end=body=>{assert(Buffer.isBuffer(body));life.started=true;queueMicrotask(()=>perform(child))};
   return child;
  });return {life,run};
 }
 let f=fake(c=>{c.stdout.emit('data',Buffer.from('ok'));c.emit('close',0)});
 const result=await f.run('--choose-pdf',Buffer.from('{}'),{},50);assert.equal(result.code,0);assert.equal(result.stdout.toString(),'ok');assert(!f.life.killed);
 for(const [work,match] of [[c=>c.stdout.emit('data',Buffer.alloc(8193)),/output-limit/],[c=>c.stderr.emit('data',Buffer.alloc(65537)),/output-limit/],[()=>{},/dialog-timeout/],[c=>c.emit('error',Error('synthetic')),/helper-failed/]]){
  f=fake(work);await assert.rejects(f.run('--choose-pdf',Buffer.from('{}'),{},20),match);assert(f.life.killed);
 }
 f=fake(()=>{});const ctrl=new AbortController(),task=f.run('--choose-pdf',Buffer.from('{}'),{},100,ctrl.signal);ctrl.abort();
 await assert.rejects(task,/dialog-canceled/);assert(f.life.killed);
 f=fake(()=>{});await assert.rejects(f.run('--arbitrary-command',Buffer.from('{}'),{},20),/invalid-operation/);assert(!f.life.started);
 console.log('PASS fixed helper argv/no shell, actual bounded runner timer/output/stderr/error/abort state, kill and no arbitrary operation (synthetic child)');
}
async function pdf(dir,choose,ordinary){
 const win=makeWindow(),view=win.webContents;let handler;
 const fake={app:{getPath:()=>dir},dialog:{showSaveDialog:ordinary},ipcMain:{handle:(key,cb)=>{assert.equal(key,'preview:pdf');handler=cb}}};
 const filename=require.resolve('../../packaging/linux/pdf.cjs'),old=Module._load;
 delete require.cache[filename];
 Module._load=function(request,parent,isMain){
  if(request==='electron')return fake;
  if(request==='./dtk-pdf-dialog.cjs')return {choosePDFSaveDialog:choose};
  return old.apply(this,arguments);
 };
 let fn;try{fn=require(filename).registerPDF}finally{Module._load=old;delete require.cache[filename]}
 fn(()=>win,root);
 const event={sender:view,senderFrame:view.mainFrame};
 assert.equal(await handler({sender:{},senderFrame:view.mainFrame}),'blocked');
 view.current=false;assert.equal(await handler(event),'changed');view.current=true;
 return {handler,event,win,view};
}
async function atomic(dir){
 const ordinaryChooser=adapter.createChooser({env:{},platform:'linux'});let dialogs=0;
 const dest=path.join(dir,'ordinary.pdf');
 const fallback=async(_win,opt)=>{assert.equal(opt.title,options(dir).title);assert.deepEqual(opt.properties,['showOverwriteConfirmation']);dialogs++;return{filePath:dest.slice(0,-4)}};
 let a=await pdf(dir,ordinaryChooser,fallback);
 assert.equal(await a.handler(a.event),'saved');assert.equal(dialogs,1);assert.equal((await fs.stat(dest)).mode&0o777,0o600);
 const before=await fs.readFile(dest);assert.equal(await a.handler(a.event),'exists');assert.deepEqual(await fs.readFile(dest),before);
 const helperTarget=path.join(dir,'helper.pdf');
 let uses=0;const choose=builder({run:async(flag)=>flag==='--probe'?probe:(uses++,accepted(helperTarget))});
 a=await pdf(dir,choose,async()=>{throw Error('unexpected ordinary chooser')});
 assert.equal(await a.handler(a.event),'saved');assert.equal(uses,1);const saved=await fs.readFile(helperTarget);
 assert.equal(await a.handler(a.event),'exists');assert.deepEqual(await fs.readFile(helperTarget),saved);
 a=await pdf(dir,builder(),async()=>{throw Error('no second dialog')});assert.equal(await a.handler(a.event),'canceled');
 a=await pdf(dir,builder({run:async(flag)=>{if(flag==='--probe')return probe;a.view.current=false;return accepted(path.join(dir,'stale.pdf'))}}),async()=>{throw Error('no second dialog')});
 assert.equal(await a.handler(a.event),'changed');
 assert.deepEqual((await fs.readdir(dir)).sort(),['helper.pdf','ordinary.pdf']);
 console.log('PASS actual original PDF IPC frame/current guard and atomic no-clobber filesystem publish for ordinary and DTK-selected path, extension retained, cancel/stale no write/no second picker; mocked PDF bytes, not Electron renderer');
}
(async()=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'letter-dtk-contract.'));try{await contract(dir);await boundedRunner();await atomic(dir)}finally{await fs.rm(dir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});
