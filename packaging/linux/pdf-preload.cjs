'use strict';
// No filename, output bytes or IPC object crosses the boundary.
const {contextBridge,ipcRenderer}=require('electron');
if(process.isMainFrame){
 contextBridge.exposeInMainWorld('savePreviewPDF',()=>ipcRenderer.invoke('preview:pdf'));
 contextBridge.exposeInMainWorld('linuxFonts',{
  status:names=>ipcRenderer.invoke('fonts:status',names),
  catalog:()=>ipcRenderer.invoke('fonts:catalog'),
  read:sha=>ipcRenderer.invoke('fonts:read',sha),
  song:()=>ipcRenderer.invoke('fonts:song')
 });
}
