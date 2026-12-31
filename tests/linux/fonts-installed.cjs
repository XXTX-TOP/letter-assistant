'use strict';
// Candidate installation verification. No test hooks ship with the application.
require('../hosted-only.cjs');
const {app}=require('electron');
const assert=require('node:assert/strict');
const root='/opt/letter-assistant-preview/resources/app';
async function check(){
 await songReady;
 await document.fonts.ready;
 const status=await window.linuxFonts.status(['宋体','SimSun','DefinitelyMissingLetterFont']);
 if(!status.includes('宋体')||!status.includes('SimSun')||status.includes('DefinitelyMissingLetterFont'))throw Error('wrong system discovery');
 if(await window.linuxFonts.read('invalid'))throw Error('unrestricted file read');
 const source=await fontSources.bound('OriginalSong');
 if(!source||source.origin!=='native'||source.known||!source.meta.match('宋体'))throw Error('system file was not bound to preview or was falsely marked as approved');
 if(nativeSong)throw Error('unapproved font became embeddable');
 const next=validDraft({...getDraft(),subject:'合成字体核对',org:'示例单位',to:'示例收文单位',body:'仅用于测试。',embed:false});
 restore(next);
 await document.fonts.ready;
 await new Promise(requestAnimationFrame);
 const computed=getComputedStyle(document.querySelector('.subject')).fontFamily;
 if(!computed.includes('OriginalSong'))throw Error('preview did not select system face');
 const report=await fontRoles.inspect(model());
 if(report.roles.title.src?.hash!==source.hash||report.roles.title.preview.includes('内置备用')||
  !report.roles.title.system?.includes('已发现'))throw Error('font proof disagrees with preview');
 return {source:source.origin,exactVersion:source.known,embedded:!!nativeSong,title:report.roles.title.preview};
}
let timeout=setTimeout(()=>app.exit(1),65000);
app.on('browser-window-created',(_,win)=>win.webContents.once('did-finish-load',async()=>{
 try{
  assert.ok(win.webContents.getLastWebPreferences().sandbox);
  await require('./enter-editor.cjs').enter(win.webContents);
  const result=await win.webContents.executeJavaScript('('+check.toString()+')()',true);
  console.log('PASS installed font source proof',JSON.stringify(result));
  clearTimeout(timeout);app.exit(0);
 }catch(e){console.error(e);app.exit(1)}
}));
require(root+'/main.cjs');
