'use strict';
// Only the primary process, after acquiring the single instance lock, may
// reclaim old staging folders. No directory walks in Downloads or in /tmp.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function requireOwned(stat){
 if(stat.uid!==process.getuid()||stat.mode&0o077)throw Error('untrusted staging permissions');
}
function checkDirectory(dir){
 const stat=fs.lstatSync(dir);
 if(!stat.isDirectory()||fs.realpathSync(dir)!==dir)throw Error('untrusted staging path');
 requireOwned(stat);
 return stat;
}
function registry(app){
 const base=app.getPath('userData');
 fs.mkdirSync(base,{recursive:true,mode:0o700});
 const dir=path.join(fs.realpathSync(base),'download-recovery');
 try{fs.mkdirSync(dir,0o700)}catch(error){if(error.code!=='EEXIST')throw error}
 checkDirectory(dir);
 return dir;
}

function discard(record,entry){
 const {dir,kind,id,dev,ino}=entry;
 if(!uuid.test(id)||path.basename(record)!==id||!path.isAbsolute(dir)||
    !['export','private'].includes(kind))throw Error('invalid staging record');
 const stage=kind==='export',base=path.basename(dir);
 if(stage?!/^\.letter-export-[a-zA-Z0-9]{6}$/.test(base):base!=='letter-private-'+id)
  throw Error('invalid staging name');
 let current;
 try{current=checkDirectory(dir)}catch(error){
  // The temporary volume may have been cleared or unmounted. Keep the
  // receipt if the parent itself is missing.
  if(error.code!=='ENOENT'||!fs.existsSync(path.dirname(dir)))throw error;
  fs.unlinkSync(record);return;
 }
 if(current.dev!==dev||current.ino!==ino)throw Error('staging directory changed');
 const marker='.owner-'+id;
 const names=fs.readdirSync(dir);
 if(stage){
  const proof=fs.lstatSync(path.join(dir,marker));
  if(!proof.isFile()||proof.nlink!==1||proof.size!==0)throw Error('missing staging identity');
  requireOwned(proof);
 }
 // Never follow links, descend into children or remove an arbitrary file
 // merely because its parent has a familiar prefix.
 const safe=stage?/^payload(?:\.crdownload)?$/:/^(?:\.org\.chromium\.Chromium\.[a-zA-Z0-9]{6}|[^/]+\.crdownload)$/;
 let unknown=false;
 for(const name of names){
  if(stage&&name===marker)continue;
  if(!safe.test(name)){unknown=true;continue}
  const file=path.join(dir,name);
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.uid!==process.getuid()){unknown=true;continue}
  fs.unlinkSync(file);
 }
 if(unknown)throw Error('unexpected staging entry');
 if(stage)fs.unlinkSync(path.join(dir,marker));
 fs.rmdirSync(dir);
 fs.unlinkSync(record);
}

function recover(app){
 const journal=registry(app);
 let blocked=0;
 for(const id of fs.readdirSync(journal)){
  if(!uuid.test(id))continue;
  try{
   const record=path.join(journal,id);
   const fd=fs.openSync(record,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
   let entry;
   try{
    const stat=fs.fstatSync(fd);
    requireOwned(stat);
    if(!stat.isFile()||stat.nlink!==1||stat.size>32768)throw Error('invalid staging record');
    entry=JSON.parse(fs.readFileSync(fd,'utf8'));
   }finally{fs.closeSync(fd)}
   discard(record,entry);
  }catch{blocked++}
 }
 return blocked;
}

function reserve(app,kind,parent){
 const journal=registry(app),id=randomUUID(),record=path.join(journal,id);
 const base=fs.realpathSync(parent),stage=kind==='export';
 const dir=stage?fs.mkdtempSync(path.join(base,'.letter-export-')):path.join(base,'letter-private-'+id);
 if(!stage)fs.mkdirSync(dir,0o700);
 const marker=path.join(dir,'.owner-'+id);
 let created=false,marked=false;
 try{
  const {dev,ino}=checkDirectory(dir);
  if(stage){fs.closeSync(fs.openSync(marker,'wx',0o600));marked=true}
  const entry={id,kind,dir,dev,ino};
  const fd=fs.openSync(record,'wx',0o600);
  created=true;
  try{fs.writeFileSync(fd,JSON.stringify(entry));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  return {dir,cleanup:()=>discard(record,entry)};
 }catch(error){
  if(created)fs.unlinkSync(record);
  if(marked)fs.unlinkSync(marker);
  fs.rmdirSync(dir);
  throw error;
 }
}
function openSpool(app){
 const blocked=recover(app);
 if(blocked)console.warn('未能确认上次导出暂存目录的归属，已保留。',blocked);
 const spool=reserve(app,'private',app.getPath('temp'));
 app.once('quit',()=>{
  try{spool.cleanup()}catch{console.warn('未能清理下载暂存目录，下次启动将重试。')}
 });
 return spool.dir;
}
function stage(app,target){
 const {dir,cleanup}=reserve(app,'export',path.dirname(target));
 const file=path.join(dir,'payload');
 try{
  fs.closeSync(fs.openSync(file,'wx',0o600));
  return {file,cleanup};
 }catch(error){cleanup();throw error}
}
module.exports={stage,openSpool};
