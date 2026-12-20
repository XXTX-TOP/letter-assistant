'use strict';
// No filename, output bytes or IPC object crosses the boundary.
const {contextBridge,ipcRenderer}=require('electron');
if(process.isMainFrame){
 contextBridge.exposeInMainWorld('savePreviewPDF',()=>ipcRenderer.invoke('preview:pdf'));
}
