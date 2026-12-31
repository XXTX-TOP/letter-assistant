'use strict';
// Environment strings are hints for presentation only, never capabilities,
// authority, command arguments or data paths. No external processes/IPC.
const desktopName='letter-assistant-preview.desktop';
const LABELS=Object.freeze({dde:'DDE（Deepin 等系统）',ukui:'UKUI（openKylin 等系统）',generic:'通用 Linux'});
function tokens(value){
 if(typeof value!=='string'||value.length>256)return [];
 return value.toLowerCase().split(':').map(v=>v.trim()).filter(Boolean);
}
function profile(env={}){
 const ids=new Set();
 for(const key of ['XDG_CURRENT_DESKTOP','XDG_SESSION_DESKTOP','DESKTOP_SESSION']){
  for(const v of tokens(env[key])){
   if(v==='deepin'||v==='dde')ids.add('dde');
   if(v==='ukui'||v==='ukui-wayland')ids.add('ukui');
  }
 }
 return ids.size===1?[...ids][0]:'generic';
}
function theme(nativeTheme){
 try{
  const v=nativeTheme?.shouldUseDarkColors;
  return typeof v==='boolean'?(v?'dark':'light'):'unknown';
 }catch{return 'unknown'}
}
function shellColor(kind,nativeTheme){
 return (kind==='dde'||kind==='ukui')&&theme(nativeTheme)==='dark'?'#20242b':'#f5f6f8';
}
function displayHint(env={}){
 const mode=typeof env.XDG_SESSION_TYPE==='string'?env.XDG_SESSION_TYPE.toLowerCase():'';
 if(mode==='wayland'||mode==='x11')return mode;
 return 'unknown';
}
function compositorHint(env={}){
 if(displayHint(env)!=='wayland')return 'unknown';
 return [env.XDG_SESSION_DESKTOP,env.DESKTOP_SESSION,env.XDG_CURRENT_DESKTOP].some(v=>tokens(v).includes('treeland'))?'treeland':'unknown';
}
function description(kind,env,nativeTheme,backend=''){
 const mode=theme(nativeTheme),display=displayHint(env),compositor=compositorHint(env);
 const requested=backend==='wayland'?'Wayland':backend==='x11'?'X11/XWayland':'由 Electron 决定';
 return [
  '桌面环境提示：'+(LABELS[kind]||LABELS.generic),
  '会话提示：'+({wayland:'Wayland',x11:'X11',unknown:'未核实'}[display]),
  '合成器提示：'+(compositor==='treeland'?'Treeland（仅会话名称）':'未核实'),
  '请求显示后端：'+requested+'（不代表已核实实际后端）',
  '系统主题：'+({dark:'深色',light:'浅色',unknown:'未核实'}[mode]),
  '窗口外壳：'+(kind==='dde'||kind==='ukui'?'跟随系统主题':'通用默认'),
  '文件选择：沿用系统对话框（由 Electron 和当前桌面决定后端）',
  '公文排版及导出不随桌面主题改变。未链接 DTK 或 UKUI Qt 组件。'
 ].join('\n');
}
function followShell(win,kind,nativeTheme){
 if((kind!=='dde'&&kind!=='ukui')||typeof nativeTheme?.on!=='function'
   ||typeof nativeTheme?.removeListener!=='function'||typeof win?.setBackgroundColor!=='function')return;
 const update=()=>{
  if(!win.isDestroyed())win.setBackgroundColor(shellColor(kind,nativeTheme));
 };
 nativeTheme.on('updated',update);
 win.once('closed',()=>nativeTheme.removeListener('updated',update));
}
// DownloadItem accepts the same SaveDialogOptions as dialog.showSaveDialog.
// Ask on the system's dialog, not a top-level unsupported boolean.
function downloadSaveOptions(defaultPath){
 return {title:'另存文件',defaultPath,properties:['showOverwriteConfirmation']};
}
module.exports={desktopName,profile,theme,shellColor,displayHint,compositorHint,description,followShell,downloadSaveOptions};
