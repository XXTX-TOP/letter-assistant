'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {downloadSaveOptions}=require('./desktop.cjs');

// DownloadItem owns its save path and may replace the inode when it finishes.
// Reserve a private directory beside the requested name, never that name itself.
function stage(target){
 const dir=fs.mkdtempSync(path.join(path.dirname(target),'.letter-export-'));
 const owner=fs.lstatSync(dir);
 const file=path.join(dir,'payload');
 function cleanup(){
  const current=fs.lstatSync(dir);
  if(!current.isDirectory()||current.dev!==owner.dev||current.ino!==owner.ino)throw Error('staging directory changed');
  for(const entry of [file,file+'.crdownload']){
   try{fs.unlinkSync(entry)}catch(error){if(error.code!=='ENOENT')throw error}
  }
  fs.rmdirSync(dir);
 }
 try{
  fs.closeSync(fs.openSync(file,'wx',0o600));
  return {file,cleanup};
 }catch(error){cleanup();throw error}
}

async function publish(file,target,bytes,current){
 const handle=await fs.promises.open(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const stat=await handle.stat();
  if(!stat.isFile()||stat.nlink!==1||stat.size!==bytes)throw Error('incomplete download');
  await handle.chmod(0o600);
  await handle.sync();
  const source=fs.lstatSync(file);
  if(!current()||source.dev!==stat.dev||source.ino!==stat.ino||source.size!==bytes)throw Error('download changed');
  // No check-then-rename or overwrite fallback. Even a new dangling symlink
  // at the destination must cause EEXIST. No asynchronous gap after current().
  fs.linkSync(file,target);
 }finally{await handle.close()}
}

function createDownloads(app,dialog,windowFor,root){
 let choosing=false,active=0;
 function warn(parent,message){
  if(!parent.isDestroyed())void dialog.showMessageBox(parent,{type:'warning',message,buttons:['确定']}).catch(()=>{});
 }
 function failed(parent,error){
  warn(parent,error.code==='EEXIST'?'同名文件已保留，本次未保存。请使用新文件名重新导出。':
   '未能保存文件。请检查可用空间和权限，改用支持硬链接的本地目录重新导出。');
 }
 function handle(event,item,wc){
  const parent=windowFor();
  const current=()=>parent&&parent===windowFor()&&!parent.isDestroyed()&&wc===parent.webContents&&
   !wc.isDestroyed()&&!wc.isCrashed()&&wc.getURL()===root;
  if(choosing||!current()){event.preventDefault();return}
  // The public picker must finish inside will-download. A nested native
  // dialog can reenter this handler or invalidate the original window.
  choosing=true;
  try{
   const source=item.getURL();
   if(!source.startsWith('blob:letterapp://editor/')){event.preventDefault();return}
   const name=path.basename(item.getFilename()).replace(/[\0-\x1f\x7f]/g,'_');
   const target=dialog.showSaveDialogSync(parent,downloadSaveOptions(path.join(app.getPath('downloads'),name)));
   if(typeof target!=='string'||!path.isAbsolute(target)||target.includes('\0')||!current()||item.getURL()!==source){
    event.preventDefault();return;
   }
   const tmp=stage(target);
   active++;
   let ended=false;
   function release(){
    parent.removeListener('closed',abort);
    active--;
    try{tmp.cleanup()}catch{warn(parent,'未能清理导出临时目录，请检查保存目录。')}
   }
   async function done(_,state){
    if(ended)return;
    ended=true;
    try{
     if(state==='cancelled')return;
     if(state!=='completed'||!current()||item.getURL()!==source||item.getSavePath()!==tmp.file)throw Error('interrupted');
     const bytes=item.getReceivedBytes(),total=item.getTotalBytes();
     if(!Number.isSafeInteger(bytes)||bytes<0||(total>0&&total!==bytes))throw Error('short download');
     await publish(tmp.file,target,bytes,current);
    }catch(error){failed(parent,error)}
    finally{release()}
   }
   function abort(){
    if(ended)return;
    try{item.cancel()}catch{}
    void done(null,'cancelled');
   }
   try{
    parent.once('closed',abort);
    item.once('done',done);
    item.setSavePath(tmp.file);
   }catch(error){
    if(!ended){ended=true;release()}
    throw error;
   }
  }catch(error){event.preventDefault();failed(parent,error)}
  finally{choosing=false}
 }
 return {handle,busy:()=>choosing||active>0};
}
module.exports={createDownloads};
