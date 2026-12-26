'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {downloadSaveOptions}=require('./desktop.cjs');

const {createHash}=require('node:crypto');
const {stage}=require('./download-staging.cjs');

async function publish(file,target,bytes,current,expected){
 const handle=await fs.promises.open(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const stat=await handle.stat();
  if(!stat.isFile()||stat.nlink!==1||stat.size!==bytes)throw Error('incomplete download');
  await handle.chmod(0o600);
  await handle.sync();
  const sealed=await handle.stat();
  if(expected){
   // A byte count alone cannot certify that the archived Blob was saved.
   const hash=createHash('sha256');
   const block=Buffer.allocUnsafe(Math.min(128*1024,bytes));
   let offset=0;
   while(offset<bytes){
    if(!current())throw Error('cancelled download');
    const {bytesRead}=await handle.read(block,0,Math.min(block.length,bytes-offset),offset);
    if(!bytesRead)throw Error('incomplete download');
    hash.update(block.subarray(0,bytesRead));
    offset+=bytesRead;
   }
   if(hash.digest('hex')!==expected)throw Error('download mismatch');
  }
  const source=fs.lstatSync(file);
  if(source.nlink!==1||source.ctimeMs!==sealed.ctimeMs||source.mtimeMs!==sealed.mtimeMs)throw Error('download changed');
  if(!current()||source.dev!==stat.dev||source.ino!==stat.ino||source.size!==bytes)throw Error('download changed');
  // No check-then-rename or overwrite fallback. Even a new dangling symlink
  // at the destination must cause EEXIST. No asynchronous gap after current().
  fs.linkSync(file,target);
  if(expected){
   const dest=fs.lstatSync(target);
   if(!dest.isFile()||dest.dev!==stat.dev||dest.ino!==stat.ino||dest.size!==bytes)throw Error('wrong output');
  }
 }finally{await handle.close()}
}

function createDownloads(app,dialog,windowFor,root,publicDownloads=app.getPath('downloads')){
 let choosing=false,epoch=0,pending=null;
 const transfers=new Set();
 // A URL can be claimed only once during this window's lifetime. Ordinary
 // unregistered downloads (drafts, attachments, other templates) stay separate.
 const used=new Set();
 function invalidate(){
  epoch++;
  pending?.finish('failed');
  for(const abort of [...transfers])abort();
 }
 function watch(event,url,bytes,sha){
  const parent=windowFor(),wc=event.sender,frame=event.senderFrame;
  const valid=()=>parent&&parent===windowFor()&&!parent.isDestroyed()&&wc===parent.webContents&&
   !wc.isDestroyed()&&!wc.isCrashed()&&frame&&wc.mainFrame===frame&&frame.url===root&&wc.getURL()===root;
  if(pending||choosing||!valid()||!Number.isSafeInteger(bytes)||bytes<=0||
     typeof sha!=='string'||!/^[0-9a-f]{64}$/.test(sha)||
     typeof url!=='string'||!/^blob:letterapp:\/\/editor\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(url)||
     used.has(url))return 'failed';
  used.add(url);
  return new Promise(resolve=>{
   const ticket=pending={url,bytes,sha,claimed:false,current:()=>pending===ticket&&valid(),finish(status){
    if(pending!==ticket)return;
    clearTimeout(ticket.timer);
    pending=null;
    resolve(status);
   }};
   // Only bound the handoff. Never time out a user choosing a location.
   ticket.timer=setTimeout(()=>ticket.finish('failed'),15000);
   try{frame.send('letter:ready',url)}catch{ticket.finish('failed')}
  });
 }
 function warn(parent,message){
  if(!parent.isDestroyed())void dialog.showMessageBox(parent,{type:'warning',message,buttons:['确定']}).catch(()=>{});
 }
 function failed(parent,error){
  warn(parent,error.code==='EEXIST'?'同名文件已保留，本次未保存。请使用新文件名重新导出。':
   '未能保存文件。请检查可用空间和权限，改用支持硬链接的本地目录重新导出。');
 }
 function handle(event,item,wc){
  const parent=windowFor(),generation=epoch;
  let ticket;
  const current=()=>generation===epoch&&parent&&(!ticket||ticket.current())&&parent===windowFor()&&!parent.isDestroyed()&&wc===parent.webContents&&
   !wc.isDestroyed()&&!wc.isCrashed()&&wc.getURL()===root;
  if(choosing||!current()){event.preventDefault();return}
  // The public picker must finish inside will-download. A nested native
  // dialog can reenter this handler or invalidate the original window.
  choosing=true;
  try{
   const source=item.getURL();
   if(!source.startsWith('blob:letterapp://editor/')){event.preventDefault();return}
   if(used.has(source)){
    if(pending?.url!==source||pending.claimed){event.preventDefault();return}
    ticket=pending;
    ticket.claimed=true;
    clearTimeout(ticket.timer);
    if(!current()){event.preventDefault();ticket.finish('failed');return}
   }
   const name=path.basename(item.getFilename()).replace(/[\0-\x1f\x7f]/g,'_');
   if(ticket&&!/\.docx$/i.test(name)){event.preventDefault();ticket.finish('failed');return}
   const target=dialog.showSaveDialogSync(parent,downloadSaveOptions(path.join(publicDownloads,name)));
   if(typeof target!=='string'||!path.isAbsolute(target)||target.includes('\0')||!current()||item.getURL()!==source){
    event.preventDefault();
    ticket?.finish(!target&&current()?'canceled':'failed');
    return;
   }
   const actualName=path.basename(target);
   if(ticket&&(!/\.docx$/i.test(actualName)||/[\\\x00-\x1f\x7f]/.test(actualName))){
    event.preventDefault();ticket.finish('failed');return;
   }
   const tmp=stage(app,target);
   let ended=false;
   function release(){
    parent.removeListener('closed',abort);
    transfers.delete(abort);
    try{tmp.cleanup()}catch{warn(parent,'未能清理导出临时目录，请检查保存目录。')}
   }
   async function done(_,state){
    if(ended)return;
    ended=true;
    try{
     if(state==='cancelled'){ticket?.finish('canceled');return}
     if(state!=='completed'||!current()||item.getURL()!==source||item.getSavePath()!==tmp.file)throw Error('interrupted');
     const bytes=item.getReceivedBytes(),total=item.getTotalBytes();
     if(!Number.isSafeInteger(bytes)||bytes<0||(total>0&&total!==bytes))throw Error('short download');
     if(ticket&&bytes!==ticket.bytes)throw Error('wrong blob size');
     await publish(tmp.file,target,bytes,current,ticket?.sha);
     if(ticket)ticket.finish(current()?{status:'saved',name:actualName,sha:ticket.sha}:'failed');
    }catch(error){
     ticket?.finish(error.code==='EEXIST'?'exists':'failed');
     failed(parent,error);
    }
    finally{release()}
   }
   function abort(){
    if(ended)return;
    try{item.cancel()}catch{}
    void done(null,'cancelled');
   }
   try{
    transfers.add(abort);
    parent.once('closed',abort);
    item.once('done',done);
    item.setSavePath(tmp.file);
   }catch(error){
    if(!ended){ended=true;release()}
    throw error;
   }
  }catch(error){event.preventDefault();ticket?.finish('failed');failed(parent,error)}
  finally{choosing=false}
 }
 return {handle,watch,invalidate,busy:()=>choosing||transfers.size>0||!!pending};
}
module.exports={createDownloads};
