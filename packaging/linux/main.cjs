'use strict';
// Keep the renderer as a document editor. It never receives a Node or general IPC
// bridge, a directory listing, credentials, a remote URL or a file:// origin.
const {app,BrowserWindow,Menu,dialog,protocol,session,ipcMain,nativeTheme}=require('electron');
const fs=require('node:fs/promises');
const path=require('node:path');
const {registerPDF}=require('./pdf.cjs');
const {register:registerFonts}=require('./fonts.cjs');
const desktop=require('./desktop.cjs');
const desktopProfile=desktop.profile(process.env);
const root='letterapp://editor/index.html';
const title='工作联系函助手 · Linux 测试版';

app.setName('letter-assistant-preview');
// Older Linux runtimes can use the identical package.json desktopName.
if(typeof app.setDesktopName==='function')app.setDesktopName(desktop.desktopName);
app.setPath('userData',path.join(app.getPath('appData'),'letter-assistant-preview'));
app.enableSandbox();
protocol.registerSchemesAsPrivileged([{scheme:'letterapp',privileges:{standard:true,secure:true}}]);

let main;
async function open(){
 const win=main=new BrowserWindow({
  title,width:1370,height:882,minWidth:740,minHeight:530,show:false,
  backgroundColor:desktop.shellColor(desktopProfile,nativeTheme),icon:path.join(__dirname,'icon.png'),
  webPreferences:{preload:path.join(__dirname,'pdf-preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,
   devTools:false,webviewTag:false,allowRunningInsecureContent:false,spellcheck:false}
 });
 desktop.followShell(win,desktopProfile,nativeTheme);
 const view=win.webContents;
 view.setWindowOpenHandler(()=>({action:'deny'}));
 view.on('will-attach-webview',e=>e.preventDefault());
 for(const key of ['will-navigate','will-frame-navigate','will-redirect'])view.on(key,e=>e.preventDefault());
 win.on('closed',()=>{main=null});
 let finished=false,closing=false;
 win.on('close',async e=>{
  if(finished)return;
  e.preventDefault();
  if(closing)return;
  closing=true;
  try{
   if(view.getURL()!==root||view.isCrashed()){win.destroy();return}
   const warning=await view.executeJavaScript("window.letterFinishWrites ? window.letterFinishWrites() : ''");
   if(warning){
    await dialog.showMessageBox(win,{type:'warning',message:'请先完成保存',detail:String(warning),buttons:['返回编辑']});
    return;
   }
   finished=true;
   win.close();
  }catch{
   if(!win.isDestroyed())await dialog.showMessageBox(win,{type:'warning',message:'未能确认保存结果，请先另存草稿。',buttons:['返回编辑']});
  }finally{closing=false}
 });
 view.on('will-prevent-unload',()=>{finished=false});
 // Explicit native Wayland must not wait indefinitely for a hidden first paint.
 // Only show after the trusted local editor has loaded; other backends retain
 // their existing ready-to-show startup path.
 const explicitWayland=app.commandLine.getSwitchValue('ozone-platform')==='wayland';
 if(!explicitWayland)win.once('ready-to-show',()=>win.show());
 await win.loadURL(root);
 if(explicitWayland&&main===win&&!win.isDestroyed()&&!view.isDestroyed()&&!view.isCrashed()&&
    !closing&&!finished&&view.getURL()===root&&!win.isVisible())win.show();
}

async function ready(){
 registerPDF(()=>main,root);
 await registerFonts(ipcMain,()=>main,root,require('./faces.json'));
 const local=session.defaultSession;
 local.protocol.handle('letterapp',async req=>{
  if(req.method!=='GET'||req.url!==root)return new Response(null,{status:404});
  return new Response(await fs.readFile(path.join(__dirname,'index.html')),{
   headers:{'Content-Type':'text/html; charset=UTF-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
  });
 });
 local.setPermissionRequestHandler((_wc,_permission,reply)=>reply(false));
 local.setPermissionCheckHandler(()=>false);
 local.webRequest.onBeforeRequest((d,reply)=>{
  reply({cancel:d.url!==root&&!d.url.startsWith('blob:letterapp://editor/')&&!d.url.startsWith('data:')});
 });
 let choosingDownload=false;
 local.on('will-download',(e,item,wc)=>{
  if(wc!==main?.webContents||wc.getURL()!==root){
   e.preventDefault();return;
  }
  // Use the public dialog wrapper: DownloadItem's native conversion in the
  // pinned runtime does not reliably accept/return named property arrays.
  // Selecting a path must finish inside will-download, before setSavePath.
  // Cancel reentrant exports rather than opening a nested second chooser.
  if(choosingDownload){e.preventDefault();return}
  const parent=main;
  choosingDownload=true;
  try{
   const source=item.getURL();
   if(!source.startsWith('blob:letterapp://editor/')){e.preventDefault();return}
   const name=path.basename(item.getFilename()).replace(/[\0-\x1f\x7f]/g,'_');
   const selected=dialog.showSaveDialogSync(parent,desktop.downloadSaveOptions(path.join(app.getPath('downloads'),name)));
   if(typeof selected!=='string'||!path.isAbsolute(selected)||selected.includes('\0')||
      main!==parent||parent.isDestroyed()||wc!==parent.webContents||wc.isDestroyed()||wc.getURL()!==root||
      item.getURL()!==source){
    e.preventDefault();return;
   }
   item.setSavePath(selected);
  }catch{e.preventDefault()}
  finally{choosingDownload=false}
 });
 Menu.setApplicationMenu(Menu.buildFromTemplate([
  {label:'文件',submenu:[{label:'关闭',role:'close'}]},
  {label:'编辑',submenu:[{role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},
   {role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'}]},
  {label:'显示',submenu:[{role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},
   {role:'zoomOut',label:'缩小'},{role:'togglefullscreen',label:'全屏'}]},
  {label:'帮助',submenu:[{label:'桌面兼容性',click:()=>{
   if(main&&!main.isDestroyed())void dialog.showMessageBox(main,{type:'info',message:'桌面兼容性',
    detail:desktop.description(desktopProfile,process.env,nativeTheme,app.commandLine.getSwitchValue('ozone-platform')),buttons:['关闭']}).catch(()=>{});
  }}]}
 ]));
 await open();
}

if(!app.requestSingleInstanceLock())app.quit();
else{
 app.on('second-instance',()=>{if(main?.isMinimized())main.restore();main?.focus()});
 app.on('window-all-closed',()=>app.quit());
 app.whenReady().then(ready).catch(e=>{console.error('本地编辑器启动失败',e.code||e.name);app.exit(1)});
}
