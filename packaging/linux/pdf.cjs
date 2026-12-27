'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {app,dialog,ipcMain}=require('electron');
const {choosePDFSaveDialog}=require('./dtk-pdf-dialog.cjs');

// Write out of sight, then publish atomically without replacing an existing
// file, even if the chosen name appeared after the user dismissed the dialog.
async function publish(target,data,current){
 const tmp=path.join(path.dirname(target),'.letter-'+randomUUID()+'.tmp');
 const file=await fs.open(tmp,'wx',0o600);
 try{
  try{await file.writeFile(data);await file.sync()}finally{await file.close()}
  if(!await current())return 'changed';
  await fs.link(tmp,target);
  return 'saved';
 }finally{await fs.unlink(tmp).catch(()=>{})}
}

function registerPDF(windowFor,root,publicDownloads=app.getPath('downloads')){
 let busy=false;
 ipcMain.handle('preview:pdf',async event=>{
  const win=windowFor(),view=win?.webContents,frame=event.senderFrame;
  if(!frame||!view||event.sender!==view||frame!==view.mainFrame||frame.url!==root||busy)return 'blocked';
  const current=async()=>!win.isDestroyed()&&!view.isCrashed()&&view.mainFrame===frame&&view.getURL()===root&&
   await view.executeJavaScript('window.previewPDFCurrent?.() === true');
  busy=true;
  try{
   if(!await current())return 'changed';
   const explicitWayland=app.commandLine?.hasSwitch?.('wayland')||
    app.commandLine?.getSwitchValue?.('ozone-platform-hint')==='wayland';
   const requestedBackend=explicitWayland?'wayland':app.commandLine?.getSwitchValue?.('ozone-platform');
   const {canceled,filePath,changed}=await choosePDFSaveDialog(win,{
    title:'另存 A4 PDF（请使用新文件名）',defaultPath:path.join(publicDownloads,'文书.pdf'),
    filters:[{name:'PDF',extensions:['pdf']}],properties:['showOverwriteConfirmation']
   },(parent,options)=>dialog.showSaveDialog(parent,options),current,requestedBackend);
   if(changed)return 'changed';
   if(canceled||!filePath)return 'canceled';
   if(!path.isAbsolute(filePath))return 'failed';
   const target=/\.pdf$/i.test(filePath)?filePath:filePath+'.pdf';
   if(!await current())return 'changed';
   // The measured .frame elements, @page, alternate landscape rule and
   // print-only font policy all come from the same editor as the preview.
   const data=await view.printToPDF({pageSize:'A4',preferCSSPageSize:true,
    printBackground:true,displayHeaderFooter:false,margins:{top:0,bottom:0,left:0,right:0}});
   if(!Buffer.isBuffer(data)||data.subarray(0,5).toString()!=='%PDF-'||
      !data.subarray(-128).includes('%%EOF'))return 'failed';
   return await publish(target,data,current);
  }catch(e){return e.code==='EEXIST'?'exists':'failed'}
  finally{busy=false}
 });
}
module.exports={registerPDF};
