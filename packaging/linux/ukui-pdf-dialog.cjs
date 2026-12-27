'use strict';
// Optional experimental desktop adapter. Never imported by the renderer.
const fs=require('node:fs/promises'), {constants}=require('node:fs'), path=require('node:path').posix;
const {spawn,execFile}=require('node:child_process'),{createHash,randomBytes}=require('node:crypto'),{TextDecoder}=require('node:util');
const {profile:desktopProfile}=require('./desktop.cjs');
const directory='/usr/libexec/letter-assistant-ukui5',helper=directory+'/choose-pdf',manifest=directory+'/bridge.json';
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
function safePath(p){return typeof p==='string'&&Buffer.byteLength(p,'utf8')<=4096&&path.isAbsolute(p)&&p===path.normalize(p)&&!p.startsWith('//')&&!/[\x00-\x1f\x7f-\x9f]/u.test(p)&&!/[\uD800-\uDFFF]/u.test(p)&&!/\/$/.test(p)&&/\.pdf$/i.test(p)}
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
const osFields=['ID','VERSION','VERSION_CODENAME','VERSION_ID'];
const safeField=s=>typeof s==='string'&&s.length>0&&s.length<=256&&!/[\x00-\x1f\x7f]/u.test(s);
function parseOS(os){
 if(typeof os!=='string'||os.length>16384)return null;
 const result={};
 for(const name of osFields){
  const candidates=os.split('\n').filter(l=>l.startsWith(name+'='));
  if(candidates.length!==1)return null;
  const match=candidates[0].match(new RegExp('^'+name+'=(?:"([^"\\\\]*)"|([^\\s"\\\\]+))$'));
  const value=match&&(match[1]||match[2]);if(!safeField(value))return null;result[name]=value;
 }
 return result.ID==='openkylin'?result:null;
}
function desktop(env,os,arch){
 if(env.LETTER_UKUI_PDF_CHOOSER!=='1'||env.LETTER_DTK_PDF_CHOOSER==='1'||desktopProfile(env)!=='ukui'||env.XDG_SESSION_TYPE!=='x11'||!env.DISPLAY||
   !String(env.XDG_CURRENT_DESKTOP||'').split(':').some(x=>x.toLowerCase()==='ukui'))return null;
 const target={x64:'x86_64',arm64:'arm64'}[arch],system=parseOS(os);if(!target||!system)return null;
 return {os:system,arch:target,debArch:arch==='x64'?'amd64':'arm64'};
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
 const clean={PATH:'/usr/bin:/bin',QT_QPA_PLATFORMTHEME:'ukui'};for(const key of keep){const v=env[key];if(typeof v==='string'&&v.length<=4096&&!v.includes('\0'))clean[key]=v}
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
 const keys='arch,baseFiles,os,proofSha256,qt,qtPackage,sha256,stylePackage,ukuiPackage,verifiedSession,version';
 return m&&Object.keys(m).sort().join(',')===keys&&m.version===1&&m.arch===target.arch&&
  m.verifiedSession==='ukui-x11-transient-v1'&&hex64.test(m.sha256||'')&&hex64.test(m.proofSha256||'')&&/^5\.15\.\d+$/.test(m.qt||'')&&
  [m.baseFiles,m.qtPackage,m.stylePackage,m.ukuiPackage].every(safeField)&&m.os&&Object.keys(m.os).sort().join(',')===osFields.join(',')&&
  osFields.every(k=>m.os[k]===target.os[k]);
}
async function readSystemOS(){
 await rootOwned('/',true);await rootOwned('/etc',true);await rootOwned('/usr',true);await rootOwned('/usr/lib',true);
 const entry=await fs.lstat('/etc/os-release');if(entry.uid!==0)throw Error('untrusted-os');
 const p=await fs.realpath('/etc/os-release');if(!['/etc/os-release','/usr/lib/os-release'].includes(p))throw Error('untrusted-os');
 return new TextDecoder('utf8',{fatal:true}).decode(await readBounded(p,16384));
}
const packageKeys=['base-files','libqt5core5a','qt5-styles-ukui','qt5-ukui-platformtheme'];
function packageMatch(raw,m,target){
 if(typeof raw!=='string'||raw.length>8192)return false;
 const lines=raw.split('\n');if(lines.pop()!==''||lines.length!==4)return false;
 const expected={'base-files':m.baseFiles,'libqt5core5a':m.qtPackage,'qt5-styles-ukui':m.stylePackage,'qt5-ukui-platformtheme':m.ukuiPackage};
 const seen=new Set();for(const l of lines){const [name,arch,version,status,...rest]=l.split('\t');if(rest.length||!packageKeys.includes(name)||seen.has(name)||arch!==target.debArch||version!==expected[name]||status!=='ii ')return false;seen.add(name)}return seen.size===4;
}
async function checkRuntimePackages(m,target){
 try{
  for(const p of ['/','/usr','/usr/bin','/var','/var/lib','/var/lib/dpkg'])await rootOwned(p,true);
  await rootOwned('/usr/bin/dpkg-query',false,true);await rootOwned('/var/lib/dpkg/status',false);
  const fmt='\${Package}\\t\${Architecture}\\t\${Version}\\t\${db:Status-Abbrev}\\n';
  const out=await new Promise((resolve,reject)=>execFile('/usr/bin/dpkg-query',['--showformat='+fmt,'--show',...packageKeys.map(k=>k+':'+target.debArch)],{encoding:'utf8',timeout:5000,maxBuffer:8192,env:{PATH:'/usr/bin:/bin',LC_ALL:'C'}},(err,stdout)=>err?reject(err):resolve(stdout)));
  return packageMatch(out,m,target);
 }catch{return false}
}
async function verified(target){
 try {
  for(const p of ['/','/usr','/usr/libexec',directory])await rootOwned(p,true);
  await rootOwned(helper,false,true);await rootOwned(manifest,false);
  const raw=await readBounded(manifest,4096),m=decode(raw,4096);
  if(!manifestPolicy(m,target))return null;
  const bytes=await readBounded(helper,16*1024*1024);
  if(createHash('sha256').update(bytes).digest('hex')!==m.sha256)return null;
  return m;
 }catch{return null}
}
function createRunner(spawner=spawn){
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
const runFixed=createRunner();
function probeMatches(result,m){
 try{const r=decode(result.stdout);
  return result.code===0&&Object.keys(r).sort().join(',')==='arch,qt,qtBuild,version'&&r.version===1&&r.arch===m.arch&&r.qt===m.qt&&r.qtBuild===m.qt;
 }catch{return false}
}
function createChooser({env=process.env,arch=process.arch,platform=process.platform,readOS=readSystemOS,check=verified,checkPackages=checkRuntimePackages,run=runFixed,nonce=()=>randomBytes(16).toString('hex')}={}){
 return async function choose(win,options,ordinary,current){
  const fallback=async()=>win.isDestroyed()?{canceled:true}:!await current()?{changed:true}:ordinary(win,options);
  let target=null;
  try{if(platform==='linux'&&env.LETTER_UKUI_PDF_CHOOSER==='1')target=desktop(env,await readOS(),arch)}catch{}
  if(!target||win.isDestroyed())return fallback();
  const parent=parentId(win);
  if(!parent)return fallback();
  let m;try{m=await check(target)}catch{}
  if(win.isDestroyed())return {canceled:true};
  if(!m||!manifestPolicy(m,target))return fallback();
  let packages=false;try{packages=await checkPackages(m,target)}catch{}
  if(win.isDestroyed())return {canceled:true};
  if(!packages)return fallback();
  const controller=new AbortController(),abort=()=>controller.abort(),view=win.webContents;
  win.once('closed',abort);view?.once('render-process-gone',abort);
  try{
   const clean=safeEnvironment(env);
   let probe;try{probe=await run('--probe',null,clean,5000,controller.signal)}catch{}
   if(controller.signal.aborted||win.isDestroyed())return {canceled:true};
   if(!probeMatches(probe||{},m))return fallback(); // No chooser shown yet.
   if(!await current())return {changed:true};
   if(controller.signal.aborted||win.isDestroyed())return {canceled:true};
   const n=nonce(),body=request(options,n,parent);
   // No fallback after this boundary: failure or cancel is final.
   const selected=await run('--choose-pdf',body,clean,180000,controller.signal);
   if(controller.signal.aborted||win.isDestroyed())return {canceled:true};
   return response(selected,n);
  }finally{win.removeListener('closed',abort);view?.removeListener('render-process-gone',abort)}
 };
}
module.exports={choosePDFSaveDialog:createChooser(),createChooser,desktop,manifestPolicy,safeEnvironment,request,response,probeMatches,parentId,createRunner,packageMatch,parseOS};
