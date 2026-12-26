'use strict';
// No filename, output bytes or IPC object crosses the boundary.
const {contextBridge,ipcRenderer}=require('electron');
if(process.isMainFrame){
 // The renderer keeps the Blob, filename and anchor. Wait for the trusted
 // main process to bind this URL before permitting the normal download.
 let waiting=false;
 contextBridge.exposeInMainWorld('saveLetterWord',async(url,bytes,start)=>{
  if(waiting||location.href!=='letterapp://editor/index.html'||typeof start!=='function'||
     !Number.isSafeInteger(bytes)||bytes<=0||typeof url!=='string'||
     !/^blob:letterapp:\/\/editor\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(url))return 'failed';
  waiting=true;
  const ready=(_,id)=>{
   if(id!==url)return;
   ipcRenderer.removeListener('letter:ready',ready);
   start();
  };
  ipcRenderer.on('letter:ready',ready);
  try{return await ipcRenderer.invoke('letter:word',url,bytes)}
  finally{waiting=false;ipcRenderer.removeListener('letter:ready',ready)}
 });
 contextBridge.exposeInMainWorld('savePreviewPDF',()=>ipcRenderer.invoke('preview:pdf'));
 contextBridge.exposeInMainWorld('linuxFonts',{
  status:names=>ipcRenderer.invoke('fonts:status',names),
  catalog:()=>ipcRenderer.invoke('fonts:catalog'),
  read:sha=>ipcRenderer.invoke('fonts:read',sha),
  song:()=>ipcRenderer.invoke('fonts:song')
 });
}
