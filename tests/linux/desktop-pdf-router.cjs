'use strict';
const assert=require('node:assert/strict'),{createRouter}=require('../../packaging/linux/dtk-pdf-dialog.cjs');
const Module=require('node:module'),{EventEmitter}=require('node:events');
const dde={XDG_CURRENT_DESKTOP:'DDE',XDG_SESSION_TYPE:'x11',DISPLAY:':99'},ukui={...dde,XDG_CURRENT_DESKTOP:'UKUI'};
const a={LETTER_DTK_PDF_CHOOSER:'1'},b={LETTER_UKUI_PDF_CHOOSER:'1'};
const opts={title:'synthetic chooser'};let calls=[];
const ordinary=async()=>{calls.push('ordinary');return {canceled:true}};
const dtk=async()=>{calls.push('dtk');return {canceled:true}};
const uk=async()=>{calls.push('ukui');return {canceled:true}};
const w={isDestroyed:()=>false};
async function exercise(env,expected,backend='',current=async()=>true,win=w){
 calls=[];const output=await createRouter({env,dtk,ukui:uk})(win,opts,ordinary,current,backend);
 assert.deepEqual(calls,expected);
 assert.deepEqual(output,expected.length?{canceled:true}:win.isDestroyed()?{canceled:true}:{changed:true});
}
(async()=>{
 await exercise(dde,['ordinary']);await exercise(ukui,['ordinary']);
 await exercise({...dde,...a},['dtk']);await exercise({...dde,...a,LETTER_DTK_PDF_ABI:'6'},['dtk'],'x11');
 await exercise({...ukui,...b},['ukui']);await exercise({...ukui,...b},['ukui'],'x11');
 for(const env of [{...dde,...a,...b},{...ukui,...a,...b},{...dde,...b},{...ukui,...a},{...dde,...a,XDG_CURRENT_DESKTOP:'DDE:UKUI'},{...ukui,...b,DESKTOP_SESSION:'dde'}, {...dde,...a,XDG_SESSION_TYPE:'wayland'},{...ukui,...b,XDG_SESSION_TYPE:'wayland'},{...dde,...a,WAYLAND_DISPLAY:'wayland-0'},{...ukui,...b,WAYLAND_SOCKET:'9'}, {...dde,...a,XDG_SESSION_TYPE:'unknown'},{...dde,LETTER_DTK_PDF_CHOOSER:'true'}])
  await exercise(env,['ordinary']);
 for(const backend of ['wayland','auto','--wayland','invalid']){await exercise({...dde,...a},['ordinary'],backend);await exercise({...ukui,...b},['ordinary'],backend)}
 await exercise({...dde,...a},[],'',async()=>false);
 await exercise({...ukui,...b},[],'',async()=>false);
 await exercise({...dde,...a},[],'',async()=>true,{isDestroyed:()=>true});
 for(const env of [dde,{...dde,...a},{...ukui,...b}]){
  let dead=false;const closing={isDestroyed:()=>dead};
  calls=[];const result=await createRouter({env,dtk,ukui:uk})(closing,opts,ordinary,async()=>{dead=true;return true});
  assert.deepEqual(result,{canceled:true});assert.deepEqual(calls,[]);
 }
 let active=true;
 const fail=async()=>{calls.push('selected-failed');throw Error('post-dispatch failure')};
 calls=[];await assert.rejects(createRouter({env:{...dde,...a},dtk:fail,ukui:uk})(w,opts,ordinary,async()=>true));assert.deepEqual(calls,['selected-failed']);
 calls=[];await assert.rejects(createRouter({env:{...ukui,...b},dtk,ukui:fail})(w,opts,ordinary,async()=>true));assert.deepEqual(calls,['selected-failed']);
 calls=[];const expired=await createRouter({env:{...dde,...a},dtk:async(w,o,f)=>{active=false;return f(w,o)},ukui:uk})(w,opts,ordinary,async()=>active);assert.deepEqual(expired,{changed:true});assert.deepEqual(calls,[]);
 // Exercise actual PDF callback's Electron backend inspection, not a string invented
 // by the router fixture. Stub only Electron lifecycle/chooser at this boundary.
 for(const [switches,expected] of [[{wayland:'', 'ozone-platform':'x11'},'wayland'],[{'ozone-platform-hint':'wayland'},'wayland'],[{'ozone-platform':'wayland'},'wayland'],[{'ozone-platform':'x11'},'x11'],[{},'']]){
  const win=new EventEmitter(),view=new EventEmitter(),url='letterapp://editor/index.html';win.isDestroyed=()=>false;win.webContents=view;
  view.isCrashed=()=>false;view.mainFrame={url};view.getURL=()=>url;view.executeJavaScript=async()=>true;
  let handler,seen;const fake={app:{getPath:()=>'/tmp',commandLine:{hasSwitch:k=>Object.hasOwn(switches,k),getSwitchValue:k=>switches[k]??''}},dialog:{showSaveDialog(){throw Error('unexpected chooser')}},ipcMain:{handle:(_k,h)=>handler=h}};
  const filename=require.resolve('../../packaging/linux/pdf.cjs'),prev=Module._load;delete require.cache[filename];
  Module._load=function(req,parent,isMain){if(req==='electron')return fake;if(req==='./dtk-pdf-dialog.cjs')return {choosePDFSaveDialog:async(_w,_o,_f,_c,backend)=>{seen=backend;return {canceled:true}}};return prev.apply(this,arguments)};
  try{require(filename).registerPDF(()=>win,url)}finally{Module._load=prev;delete require.cache[filename]}
  assert.equal(await handler({sender:view,senderFrame:view.mainFrame}),'canceled');assert.equal(seen,expected);
 }
 console.log('PASS mutually exclusive current X11-only DTK/UKUI route, default ordinary, Wayland/XWayland/unknown/both fallback, stale/no double chooser and actual PDF backend request capture');
})().catch(e=>{console.error(e);process.exitCode=1});
