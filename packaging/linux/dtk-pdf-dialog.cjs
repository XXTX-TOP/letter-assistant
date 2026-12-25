'use strict';
// Optional experimental desktop adapter. Never imported by the renderer.
const fs=require('node:fs/promises'), {constants}=require('node:fs'), path=require('node:path').posix;
const {spawn}=require('node:child_process'),{createHash,randomBytes}=require('node:crypto'),{TextDecoder}=require('node:util');
const {profile:desktopProfile}=require('./desktop.cjs');
const directories=Object.freeze({'5':'/usr/libexec/letter-assistant-dtk5','6':'/usr/libexec/letter-assistant-dtk6'});
function fixedDirectory(abi='5'){return abi==='5'||abi==='6'?directories[abi]:null}
const title='另存 A4 PDF（请使用新文件名）',limit=8192;
const hex32=/^[a-f0-9]{32}$/,hex64=/^[a-f0-9]{64}$/,xid=/^[1-9a-f][a-f0-9]{0,7}$/;
function canonical(obj){const ordered={};for(const k of Object.keys(obj).sort())ordered[k]=obj[k];return Buffer.from(JSON.stringify(ordered),'utf8')}
function decode(raw,max=limit){
 if(!Buffer.isBuffer(raw)||!raw.length||raw.length>max)throw Error('invalid-helper-reply');
 let obj;
 try{obj=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(raw))}catch{throw Error('invalid-helper-reply')}
 if(!obj||typeof obj!=='object'||Array.isArray(obj)||!canonical(obj).equals(raw))throw Error('invalid-helper-reply');
 return obj;
}
function safePath(p){return typeof p==='string'&&Buffer.byteLength(p,'utf8')<=4096&&path.isAbsolute(p)&&p===path.normalize(p)&&!p.startsWith('//')&&!/[\x00-\x1f\x7f]/u.test(p)&&!/\/$/.test(p)&&/\.pdf$/i.test(p)}
function request(options,nonce,parent){
 if(!options||options.title!==title||!safePath(options.defaultPath)||!hex32.test(nonce)||!xid.test(parent)||
    !Array.isArray(options.filters)||options.filters.length!==1||options.filters[0]?.name!=='PDF'||
    JSON.stringify(options.filters[0]?.extensions)!=='["pdf"]'||JSON.stringify(options.properties)!=='["showOverwriteConfirmation"]')throw Error('unsupported-dialog');
 const raw=canonical({defaultPath:options.defaultPath,nonce,parentXid:parent,version:1});
 if(raw.length>limit)throw Error('unsupported-dialog');return raw;
}
function response(result,nonce){
 if(!result||result.code!==0||!hex32.test(nonce))throw Error('invalid-helper-reply');
 const obj=decode(result.stdout),keys=Object.keys(obj).sort().join(',');
 if(obj.version!==1||obj.nonce!==nonce)throw Error('invalid-helper-reply');
 if(obj.status==='canceled'&&keys==='nonce,status,version')return {canceled:true};
 if(obj.status==='accepted'&&keys==='filePath,nonce,status,version'&&safePath(obj.filePath))return {canceled:false,filePath:obj.filePath};
 throw Error('invalid-helper-reply');
}
function desktop(env,os,arch){
 if(env.LETTER_DTK_PDF_CHOOSER!=='1'||desktopProfile(env)!=='dde'||env.XDG_SESSION_TYPE!=='x11'||!env.DISPLAY||
   !String(env.XDG_CURRENT_DESKTOP||'').split(':').some(x=>['dde','deepin'].includes(x.toLowerCase())))return null;
 const read=name=>{
  const match=os.match(new RegExp('^'+name+'=(?:"([^"\\n]*)"|([^\\s"\\n]+))$','m'));return match&&(match[1]||match[2]);
 };
 const id=read('ID'),version=read('VERSION_ID');
 if(id!=='deepin'||!/^((23|25)(\.\d+)*)$/.test(version||''))return null;
 const target={x64:'x86_64',arm64:'arm64'}[arch];if(!target)return null;
 const major=version.split('.')[0],abi=env.LETTER_DTK_PDF_ABI??'5';
 // Qt6 is an independently built Deepin 25 X11 helper. Never substitute DTK5.
 if(abi==='6')return major==='25'?{major,arch:target,abi:'6'}:null;
 if(abi!=='5')return null;
 return {major,arch:target};
}
function parentId(win){
 try{
  const b=win.getNativeWindowHandle();if(!Buffer.isBuffer(b)||![4,8].includes(b.length))return null;
  const n=b.length===4?BigInt(b.readUInt32LE()):b.readBigUInt64LE();
  return n>0n&&n<=0xffffffffn?n.toString(16):null;
 }catch{return null}
}
function safeEnvironment(env){
 const keep=['HOME','DISPLAY','XAUTHORITY','XDG_RUNTIME_DIR','XDG_DATA_HOME','XDG_CONFIG_HOME','XDG_CONFIG_DIRS','XDG_DATA_DIRS','DBUS_SESSION_BUS_ADDRESS','LANG','LC_ALL','LC_CTYPE','XDG_CURRENT_DESKTOP','XDG_SESSION_TYPE','DESKTOP_SESSION'];
 const clean={PATH:'/usr/bin:/bin'};for(const key of keep){const v=env[key];if(typeof v==='string'&&v.length<=4096&&!v.includes('\0'))clean[key]=v}
 return clean;
}
async function rootOwned(p,dir,exec=false){
 const st=await fs.lstat(p);
 if(st.isSymbolicLink()||st.uid!==0||(st.mode&0o022)!==0||(dir?!st.isDirectory():!st.isFile())||(exec&&(st.mode&0o111)===0))throw Error('untrusted-helper');
 return st;
}
async function readBounded(p,max){
 const fd=await fs.open(p,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const st=await fd.stat();if(!st.isFile()||st.uid!==0||(st.mode&0o022)!==0||st.size<=0||st.size>max)throw Error('untrusted-helper');
  const bytes=await fd.readFile();if(bytes.length!==st.size)throw Error('untrusted-helper');return bytes;
 }finally{await fd.close()}
}
function manifestPolicy(m,target){
 const keys='arch,dtkBuild,dtkRuntime,major,qt,sha256,verifiedSession,version';
 const abi=target?.abi??'5';if(!fixedDirectory(abi)||(abi==='6'&&target.major!=='25'))return false;
 const six=abi==='6',verifiedSession=six?'dde-x11-dtk6-transient-v1':'dde-x11-transient-v1';
 return m&&Object.keys(m).sort().join(',')===keys&&m.version===1&&m.major===target.major&&m.arch===target.arch&&
  m.verifiedSession===verifiedSession&&hex64.test(m.sha256||'')&&(six?/^6\.\d+\.\d+$/:/^5\.15\.\d+$/).test(m.qt||'')&&
  Number.isSafeInteger(m.dtkBuild)&&m.dtkBuild>=(six?0x06000000:0x05000000)&&m.dtkBuild<(six?0x07000000:0x06000000)&&m.dtkBuild===m.dtkRuntime;
}
async function verified(target){
 try {
  const directory=fixedDirectory(target?.abi??'5');if(!directory)return null;
  const helper=directory+'/choose-pdf',manifest=directory+'/bridge.json';
  for(const p of ['/','/usr','/usr/libexec',directory])await rootOwned(p,true);
  await rootOwned(helper,false,true);await rootOwned(manifest,false);
  const raw=await readBounded(manifest,4096),m=decode(raw,4096);
  if(!manifestPolicy(m,target))return null;
  const bytes=await readBounded(helper,16*1024*1024);
  if(createHash('sha256').update(bytes).digest('hex')!==m.sha256)return null;
  return m;
 }catch{return null}
}
function createRunner(spawner=spawn,abi='5'){
 const directory=fixedDirectory(abi);if(!directory)throw Error('invalid-abi');
 const helper=directory+'/choose-pdf';
 return function runFixed(flag,input,env,timeout,signal){
 // Helper, argv and executable path are fixed. No shell, PATH lookup or
 // renderer data. Bounded stdout/stderr, fail closed once chooser is started.
 if(!['--probe','--choose-pdf'].includes(flag))return Promise.reject(Error('invalid-operation'));
 return new Promise((resolve,reject)=>{
  if(signal?.aborted)return reject(Error('dialog-canceled'));
  let child,settled=false,bytes=0,stderr=0,chunks=[];
  const finish=(error,result)=>{
   if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);
   if(error){if(child&&!child.killed)child.kill('SIGKILL');reject(error)}else resolve(result)
  };
  const abort=()=>finish(Error('dialog-canceled'));
  const timer=setTimeout(()=>finish(Error('dialog-timeout')),timeout);
  try{child=spawner(helper,[flag],{shell:false,stdio:['pipe','pipe','pipe'],env})}catch(e){finish(Error('helper-unavailable'));return}
  signal?.addEventListener('abort',abort,{once:true});
  child.once('error',()=>finish(Error('helper-failed')));
  child.stdout.on('data',b=>{bytes+=b.length;if(bytes>limit)finish(Error('output-limit'));else chunks.push(b)});
  child.stderr.on('data',b=>{stderr+=b.length;if(stderr>65536)finish(Error('output-limit'))});
  child.stdin.on('error',()=>finish(Error('helper-failed')));
  child.once('close',(code)=>finish(null,{code,stdout:Buffer.concat(chunks)}));
  child.stdin.end(input||Buffer.alloc(0));
 });
 };
}
const runFixed=createRunner(),runFixed6=createRunner(spawn,'6');
function probeMatches(result,m){
 try{const r=decode(result.stdout);
  return result.code===0&&Object.keys(r).sort().join(',')==='arch,dtkBuild,dtkRuntime,qt,version'&&r.version===1&&r.arch===m.arch&&r.qt===m.qt&&r.dtkBuild===m.dtkBuild&&r.dtkRuntime===m.dtkRuntime;
 }catch{return false}
}
function createChooser({env=process.env,arch=process.arch,platform=process.platform,readOS=()=>fs.readFile('/etc/os-release','utf8'),check=verified,run,nonce=()=>randomBytes(16).toString('hex')}={}){
 return async function choose(win,options,ordinary,current){
  let target=null;
  try{if(platform==='linux'&&env.LETTER_DTK_PDF_CHOOSER==='1')target=desktop(env,await readOS(),arch)}catch{}
  if(!target||win.isDestroyed())return win.isDestroyed()?{canceled:true}:ordinary(win,options);
  const parent=parentId(win);
  if(!parent)return ordinary(win,options);
  let m;try{m=await check(target)}catch{}
  if(win.isDestroyed())return {canceled:true};
  if(!m||!manifestPolicy(m,target))return ordinary(win,options);
  const execute=run??(target.abi==='6'?runFixed6:runFixed);
  const controller=new AbortController(),abort=()=>controller.abort(),view=win.webContents;
  win.once('closed',abort);view?.once('render-process-gone',abort);
  try{
   const clean=safeEnvironment(env);
   let probe;try{probe=await execute('--probe',null,clean,5000,controller.signal)}catch{}
   if(controller.signal.aborted||win.isDestroyed())return {canceled:true};
   if(!probeMatches(probe||{},m))return ordinary(win,options); // No chooser shown yet.
   if(!await current())return {changed:true};
   if(controller.signal.aborted||win.isDestroyed())return {canceled:true};
   const n=nonce(),body=request(options,n,parent);
   // No fallback after this boundary: failure or cancel is final.
   const selected=await execute('--choose-pdf',body,clean,180000,controller.signal);
   if(controller.signal.aborted||win.isDestroyed())return {canceled:true};
   return response(selected,n);
  }finally{win.removeListener('closed',abort);view?.removeListener('render-process-gone',abort)}
 };
}
// A single route for each explicit opt-in, never an X11 helper on Wayland.
// Adapter verification/fallback still owns its own target receipt and probe.
function createRouter({env=process.env,dtk=createChooser({env}),ukui=require('./ukui-pdf-dialog.cjs').createChooser({env})}={}){
 return async function route(win,options,ordinary,current,requestedBackend=''){
  const fallback=async()=>{
   if(win.isDestroyed())return {canceled:true};
   if(!await current())return {changed:true};
   if(win.isDestroyed())return {canceled:true};
   return ordinary(win,options);
  };
  const wantDtk=env.LETTER_DTK_PDF_CHOOSER==='1',wantUkui=env.LETTER_UKUI_PDF_CHOOSER==='1';
  if(wantDtk===wantUkui||env.XDG_SESSION_TYPE!=='x11'||env.WAYLAND_DISPLAY||env.WAYLAND_SOCKET||
     !['','x11'].includes(requestedBackend))return fallback();
  const kind=desktopProfile(env);
  const selected=wantDtk&&kind==='dde'?dtk:wantUkui&&kind==='ukui'?ukui:null;
  if(!selected)return fallback();
  if(win.isDestroyed())return {canceled:true};
  if(!await current())return {changed:true};
  if(win.isDestroyed())return {canceled:true};
  // A selected adapter is responsible for rejecting errors after dispatch.
  // Never retry through another adapter or a second ordinary dialog.
  return selected(win,options,fallback,current);
 };
}
module.exports={choosePDFSaveDialog:createRouter(),createRouter,createChooser,desktop,manifestPolicy,safeEnvironment,request,response,probeMatches,parentId,createRunner};
