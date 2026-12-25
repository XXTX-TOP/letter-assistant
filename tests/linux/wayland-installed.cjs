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
app.once('browser-window-created',(_,win)=>{
 win.once('show',async()=>{
  try{
   assert.ok(win.isVisible()&&!win.isDestroyed());
   const wc=win.webContents;
   const view=await wc.executeJavaScript(`(async()=>{
    await songReady;await document.fonts.ready;
    await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
    return {visible:document.visibilityState==='visible',pages:document.querySelectorAll('.paper').length,secure:isSecureContext};
   })()`);
   assert.ok(view.visible&&view.secure&&view.pages>0&&win.isVisible());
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
  }catch(e){console.error(e);app.exit(1)}
 });
});
require('./installed.cjs');
