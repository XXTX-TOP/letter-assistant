'use strict';
// Private actual DTK fixture executable, from the independently verified SDK.
// No automatic product install, no real DDE session or user docs.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),fsp=require('node:fs/promises'),{spawnSync}=require('node:child_process'),{EventEmitter}=require('node:events'),Module=require('node:module');
const a=require('../../packaging/linux/dtk-pdf-dialog.cjs'),sdk=path.resolve(process.argv[2]||'');
if(!process.argv[2]||!fs.statSync(path.join(sdk,'chooser-fixture')).isDirectory())throw Error('explicit fixed synthetic scratch required');
const root=path.join(sdk,'chooser-fixture'),lib=path.join(sdk,'sdk/usr/lib/x86_64-linux-gnu'),loader='/usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2';
const clean={HOME:path.join(sdk,'home'),TMPDIR:path.join(sdk,'tmp'),XDG_CONFIG_HOME:path.join(sdk,'config'),XDG_CACHE_HOME:path.join(sdk,'cache'),XDG_DATA_HOME:path.join(sdk,'data'),XDG_RUNTIME_DIR:path.join(sdk,'runtime'),XDG_DATA_DIRS:path.join(sdk,'sdk/usr/share'),QT_QPA_PLATFORM:'offscreen',QT_PLUGIN_PATH:path.join(lib,'qt5/plugins'),QT_QPA_PLATFORM_PLUGIN_PATH:path.join(lib,'qt5/plugins/platforms'),DBUS_SESSION_BUS_ADDRESS:'unix:path='+path.join(sdk,'runtime/no-session'),DBUS_SYSTEM_BUS_ADDRESS:'unix:path='+path.join(sdk,'runtime/no-system'),GSETTINGS_BACKEND:'memory',LANG:'C',PATH:'/usr/bin:/bin'};
const nonce='0123456789abcdef0123456789abcdef',url='letterapp://editor/index.html';
const options={title:'另存 A4 PDF（请使用新文件名）',defaultPath:path.join(root,'文书.pdf'),filters:[{name:'PDF',extensions:['pdf']}],properties:['showOverwriteConfirmation']};
function child(binary,flag,body){
 const r=spawnSync(loader,['--library-path',lib,'./'+binary,flag],{cwd:sdk,env:clean,input:body||Buffer.alloc(0),timeout:30000,maxBuffer:128*1024});
 assert.equal(r.error,undefined);fs.appendFileSync(path.join(sdk,'chooser-v2-real-stderr.log'),r.stderr);
 return {code:r.status,stdout:r.stdout};
}
const probe=child('dtk-pdf-chooser','--probe');
assert.equal(probe.code,0);
const actual=JSON.parse(probe.stdout);
assert.deepEqual(actual,{arch:'x86_64',dtkBuild:84347904,dtkRuntime:84347904,qt:'5.15.15',version:1});
const m={...actual,major:'23',sha256:'a'.repeat(64),verifiedSession:'dde-x11-transient-v1'};
assert(a.manifestPolicy(m,{major:'23',arch:'x86_64'}));assert(a.probeMatches(probe,m));
const req=a.request(options,nonce,'1');
function make(mode){
 // Production bridge admission mocked for unavailable actual Deepin desktop;
 // real argv, ABI probe and fixture chooser run in private Debian offscreen.
 return a.createChooser({env:{LETTER_DTK_PDF_CHOOSER:'1',XDG_CURRENT_DESKTOP:'DDE',XDG_SESSION_TYPE:'x11',DISPLAY:':9'},platform:'linux',arch:'x64',
 readOS:async()=>'ID=deepin\nVERSION_ID=23',check:async()=>m,nonce:()=>nonce,
 run:async(flag,body)=>flag==='--probe'?probe:child('dtk-pdf-chooser-fixture',mode,body)});
}
function register(choose){
 const win=new EventEmitter(),view=new EventEmitter();win.isDestroyed=()=>false;win.getNativeWindowHandle=()=>Buffer.from([1,0,0,0,0,0,0,0]);win.webContents=view;
 view.isCrashed=()=>false;view.getURL=()=>url;view.mainFrame={url};view.executeJavaScript=async()=>true;view.printToPDF=async()=>Buffer.from('%PDF-synthetic\n%%EOF');
 let handler;const fake={app:{getPath:()=>root},dialog:{showSaveDialog:()=>{throw Error('no second picker')}},ipcMain:{handle:(_key,cb)=>handler=cb}};
 const filename=require.resolve('../../packaging/linux/pdf.cjs'),old=Module._load;delete require.cache[filename];
 Module._load=function(req,parent,isMain){if(req==='electron')return fake;if(req==='./dtk-pdf-dialog.cjs')return {choosePDFSaveDialog:choose};return old.apply(this,arguments)};
 try{require(filename).registerPDF(()=>win,url)}finally{Module._load=old;delete require.cache[filename]}
 return()=>handler({sender:view,senderFrame:view.mainFrame});
}
(async()=>{
 assert.deepEqual(fs.readdirSync(root),[]);
 // Real native parser admission before any GUI and compile-only fixture flags.
 const bad=Buffer.from('{"defaultPath":"/tmp/x.pdf","nonce":"bad","parentXid":"1","version":1}');
 assert.equal(child('dtk-pdf-chooser-fixture','--fixture-accept',bad).code,1);
 assert.equal(child('dtk-pdf-chooser','--fixture-accept',req).code,1);
 assert.equal(child('dtk-pdf-chooser','--choose-pdf',bad).code,1);
 for(const b of [Buffer.alloc(8193,1),Buffer.from('{}'),Buffer.from(req.toString().replace('"parentXid":"1"','"parentXid":"0"')),Buffer.from(req.toString().replace('"version":1','"version":1,"version":1'))]){
  assert.equal(child('dtk-pdf-chooser-fixture','--fixture-accept',b).code,1);
 }
 // Actual Node request + actual DFileDialog response with nonce.
 const nativeAccepted=a.response(child('dtk-pdf-chooser-fixture','--fixture-accept',req),nonce);
 assert.deepEqual(nativeAccepted,{canceled:false,filePath:path.join(root,'approved.pdf')});
 assert.deepEqual(a.response(child('dtk-pdf-chooser-fixture','--fixture-cancel',req),nonce),{canceled:true});
 assert.deepEqual(fs.readdirSync(root),[]);
 const target=path.join(root,'approved.pdf');
 try{
  assert.equal(await register(make('--fixture-accept'))(),'saved'); // real fs original handler, mocked PDF bytes
  const bytes=await fsp.readFile(target);assert.equal((await fsp.stat(target)).mode&0o777,0o600);
  assert.equal(await register(make('--fixture-existing-yes'))(),'exists');assert.deepEqual(await fsp.readFile(target),bytes);
  assert.equal(await register(make('--fixture-existing-no'))(),'canceled');assert.deepEqual(await fsp.readFile(target),bytes);
  assert.deepEqual(fs.readdirSync(root),['approved.pdf']);
 }finally{await fsp.unlink(target).catch(()=>{})}
 assert.deepEqual(fs.readdirSync(root),[]);
 console.log('PASS actual ABI probe and nonce/root-normalized request with real DFileDialog helper; actual PDF-handler atomic save on approved synthetic path, existing Yes→exists, No→canceled, identical bytes, no second picker; mocked printToPDF and desktop admission, non-DDE offscreen');
})().catch(e=>{console.error(e);process.exitCode=1});
