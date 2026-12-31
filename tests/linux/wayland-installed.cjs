'use strict';
// Test entry only: add actual visible content evidence to the original fixture.
require('../hosted-only.cjs');
const {app}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const stage=process.argv.at(-1);
assert.ok(['write','restore'].includes(stage));
assert.equal(process.versions.electron,'45.8.2');
assert.equal(app.commandLine.getSwitchValue('ozone-platform'),'wayland');
for(const key of ['DISPLAY','XAUTHORITY','WAYLAND_SOCKET'])assert.equal(process.env[key],undefined);
assert.equal(process.env.XDG_SESSION_TYPE,'wayland');
assert.equal(process.env.WAYLAND_DISPLAY,'letter-wayland-fixture');
// The original installed fixture requests close only after its assertions.
// Hold that request, not the product's visibility, until capture is proven.
function closeAfterVisibleCapture(win,waiting){
 const descriptor=Object.getOwnPropertyDescriptor(win,'close'),original=win.close;
 let pending=false,complete=false;
 const held=()=>{if(!pending){pending=true;waiting()}};
 Object.defineProperty(win,'close',{value:held,writable:true,configurable:true});
 return ()=>{
  if(complete)throw new Error('duplicate visible capture completion');
  complete=true;
  if(descriptor)Object.defineProperty(win,'close',descriptor);else delete win.close;
  assert.equal(win.close,original);
  if(pending)win.close();
 };
}
console.log('BEGIN standard Wayland fixture',stage);
app.once('before-quit',()=>console.log('TRACE standard Wayland fixture before-quit',stage));
app.once('browser-window-created',(_,win)=>{
 console.log('TRACE standard Wayland fixture window created',stage);
 const releaseClose=closeAfterVisibleCapture(win,()=>console.log('TRACE original fixture close waiting for genuine visible capture',stage));
 win.once('ready-to-show',()=>console.log('TRACE standard Wayland fixture ready-to-show',stage));
 win.webContents.once('did-finish-load',()=>console.log('TRACE standard Wayland fixture loaded',stage));
 win.once('show',async()=>{
  console.log('TRACE standard Wayland fixture show',stage);
  try{
   assert.ok(win.isVisible()&&!win.isDestroyed());
   const wc=win.webContents;
   const view=await wc.executeJavaScript(`(async()=>{
    // The installed entry traverses the centre. Observe it without making a second choice.
    const deadline=performance.now()+14000;
    while(!document.querySelector('#body')?.getClientRects().length){
     if(performance.now()>=deadline)throw Error('Editor not visible after entering a document');
     await new Promise(resolve=>setTimeout(resolve,32));
    }
    await songReady;await document.fonts.ready;
    await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
    return {visible:document.visibilityState==='visible',pages:document.querySelectorAll('.paper').length,secure:isSecureContext};
   })()`);
   assert.ok(view.visible&&view.secure&&view.pages>0&&win.isVisible());
   console.log('TRACE standard Wayland fixture visible DOM',stage);
   const image=await wc.capturePage(),size=image.getSize(),bits=image.toBitmap();
   assert.ok(!image.isEmpty()&&size.width>200&&size.height>200);
   assert.equal(bits.length,size.width*size.height*4);
   const colors=new Set();
   for(let y=0;y<size.height;y+=Math.max(1,Math.floor(size.height/48)))
    for(let x=0;x<size.width;x+=Math.max(1,Math.floor(size.width/48)))colors.add(bits.readUInt32LE((y*size.width+x)*4));
   assert.ok(colors.size>4,'blank or uniform visible content');
   const report={stage,visible:view.visible,pages:view.pages,width:size.width,height:size.height,sampledColors:colors.size};
   fs.writeFileSync(path.join(process.env.RUNNER_TEMP,'linux-evidence','wayland-view-'+stage+'.json'),JSON.stringify(report),{flag:'wx'});
   console.log('PASS actual visible Electron content capture',JSON.stringify(report));
   releaseClose();
  }catch(e){console.error(e);app.exit(1)}
 });
});
require('./installed.cjs');
