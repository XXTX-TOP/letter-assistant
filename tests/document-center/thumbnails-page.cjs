'use strict';
// One synthetic, disconnected page, no application, browser profile or user
// documents. Pass a locally approved chrome-headless-shell executable.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright-core');
const hosted=process.argv[2]==='--hosted-chrome';
if(hosted){
 require('../hosted-only.cjs');
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(process.platform,'linux');
}
const shell=hosted?'/usr/bin/google-chrome':process.argv[2];
assert.ok(hosted||shell&&path.isAbsolute(shell)&&/^chrome-headless-shell(?:\.exe)?$/.test(path.basename(shell)),
 'Usage: node tests/document-center/thumbnails-page.cjs /path/to/chrome-headless-shell');
const source=fs.readFileSync(path.join(__dirname,'../../src/document-center/thumbnails.js'),'utf8');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'la-cover-smoke-'));
const page=path.join(dir,'page.html');
(async()=>{
let browser;
try{
 fs.writeFileSync(page,`<!doctype html><meta charset="utf-8">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
 <style>
 body{margin:0}
 main{visibility:hidden}
 .paper{width:800px;height:1120px;transform-origin:0 0;transform:scale(.5);background:#fff;position:relative}
 .paper *{position:absolute;margin:0}
 h1{font:700 36px/42px serif;left:100px;top:90px;width:540px;border-bottom:3px solid #101010}
 p{font:24px/34px sans-serif;left:100px;top:205px;width:240px}
 img{left:100px;top:510px;width:120px;height:80px}
 .dim{left:100px;top:780px;color:#f00;font:48px serif}
 </style><body>
 <main><article class="paper"><h1>虚构文稿 · Demo</h1>
 <p>仅核对首张纸面的位置与分行。继续复核第二行。</p>
 <img alt="合成色块"><img id="brand" style="left:280px" alt="合成矢量块"><span class="dim">XXXX</span></article>
 <article class="paper" style="background:red">Never used</article></main>
 <script>${source}</script>
 <script>
 const fixture=document.createElement('canvas');
 fixture.width=120;fixture.height=80;
 const ctx=fixture.getContext('2d');ctx.fillStyle='#119955';ctx.fillRect(0,0,120,80);
 document.querySelector('img').src=fixture.toDataURL();
 const art='<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#1122dd"/></svg>';
 const sourceURL=URL.createObjectURL(new Blob([art],{type:'image/svg+xml'}));
 document.querySelector('#brand').src=sourceURL;
 let calls=0,pixels=null;
 const orig=HTMLCanvasElement.prototype.toBlob;
 HTMLCanvasElement.prototype.toDataURL=()=>{throw Error('synchronous cover')};
 HTMLCanvasElement.prototype.toBlob=function(callback,m,q){
  calls++;
  pixels=this.getContext('2d').getImageData(0,0,this.width,this.height);
  return orig.call(this,callback,m,q);
 };
 window.addEventListener('load',async()=>{
  const put=v=>document.body.setAttribute('data-result',v);
  try{
   const svc=createLetterThumbnails({store:{resolve(){throw Error()}}});
   const row={source:'recovery',id:'r-'+'1'.repeat(64),version:'b'.repeat(64)};
   if(!await svc.capture(row,document.querySelector('main')))return put('capture');
   if(calls)return put('early');
   const tile=svc.surface(row);
   if(!tile||tile.width!==257||tile.height!==360||calls)return put('tile');
   const live=tile.getContext('2d').getImageData(0,0,tile.width,tile.height);
   tile.width=tile.height=0;
   const image=await svc.thumbnail(row);
   if(!image.startsWith('data:image/png;base64,iVBOR')||calls!==1)return put('encode');
   if(live.data.length!==pixels.data.length||!live.data.every((v,i)=>v===pixels.data[i]))return put('tile-mismatch');
   if(pixels.width!==257||pixels.height!==360)return put('aspect');
   let heading=0,first=0,second=0,green=0,blue=0,red=0;
   for(let n=0;n<pixels.data.length;n+=4){
    const y=Math.floor(n/4/pixels.width);
    const r=pixels.data[n],g=pixels.data[n+1],b=pixels.data[n+2];
    if(r<180&&g<180&&b<180){if(y>=27&&y<50)heading++;if(y>=65&&y<77)first++;if(y>=77&&y<100)second++}
    if(r<50&&g>110&&b<110&&y>=163&&y<191)green++;
    if(r<50&&g<65&&b>170&&y>=163&&y<191)blue++;
    if(r>200&&g<140&&b<140)red++;
   }
   svc.close();
   const ok=heading>=25&&first>=25&&second>=25&&green>=500&&blue>=500&&red===0;
   // Diagnostic control for Linux LCD text. Replay this one synthetic
   // sheet with an opaque backing surface, counting red pixels by region.
   // No thresholds or pass conditions depend on the control.
   const context=HTMLCanvasElement.prototype.getContext;
   HTMLCanvasElement.prototype.getContext=function(kind,options){
    return context.call(this,kind,options?.willReadFrequently?{...options,alpha:false}:options);
   };
   const opaque=createLetterThumbnails({});
   if(!await opaque.capture(row,document.querySelector('main')))return put('control-capture');
   await opaque.thumbnail(row);opaque.close();
   HTMLCanvasElement.prototype.getContext=context;
   let redText=0,redOther=0;
   for(let n=0;n<pixels.data.length;n+=4){
    if(pixels.data[n]>200&&pixels.data[n+1]<140&&pixels.data[n+2]<140){
     const y=Math.floor(n/4/pixels.width);
     if(y>=26&&y<=114)redText++;
     else redOther++;
    }
   }
   document.documentElement.dataset.reference=redText+'-'+redOther;
   // Ensure a deliberately INCLUDED red mark remains detectable.
   document.querySelector('.dim').classList.remove('dim');
   const marker=document.querySelector('.paper span');
   marker.style.cssText='top:780px;left:100px;width:64px;height:64px;background:#f00;color:#f00';
   const positive=createLetterThumbnails({});
   if(!await positive.capture(row,document.querySelector('main')))return put('positive-capture');
   await positive.thumbnail(row);positive.close();
   URL.revokeObjectURL(sourceURL);
   let positiveCount=0;
   for(let n=0;n<pixels.data.length;n+=4){
    const y=Math.floor(n/4/pixels.width);
    if(y>=250&&y<=274&&pixels.data[n]>200&&pixels.data[n+1]<140&&pixels.data[n+2]<140)positiveCount++;
   }
   if(positiveCount<250)return put('red-control');
   put([ok?'ok':'pixels',pixels.width,pixels.height,heading,first,second,green,blue,red].join('-'));
  }catch{put('failed')}
 });
 </script>`);
 // The image and blob decodes after load are asynchronous. A --dump-dom
 // subprocess can exit before those operations or hang during profile teardown.
 // Wait for the actual final measurement within the original ten-second budget.
 const deadline=performance.now()+10000;
 function remaining(){
  const ms=Math.floor(deadline-performance.now());
  assert.ok(ms>0,'thumbnail test exceeded ten seconds');
  return ms;
 }
 browser=await chromium.launch({executablePath:shell,headless:true,chromiumSandbox:true,timeout:remaining(),
  args:['--disable-background-networking','--disable-extensions','--disable-gpu','--disable-component-update',
   '--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND','--no-first-run','--no-default-browser-check']});
 const tab=await browser.newPage({offline:true,serviceWorkers:'block',acceptDownloads:false});
 const faults=[];
 tab.on('pageerror',err=>faults.push(err.message));
 tab.on('request',req=>{if(!/^(?:file|data|blob|about):/.test(req.url()))faults.push('external request')});
 await tab.goto(pathToFileURL(page).href,{timeout:remaining()});
 await tab.waitForSelector('body[data-result]',{state:'attached',timeout:remaining()});
 const [result,reference]=await tab.evaluate(()=>[document.body.dataset.result,document.documentElement.dataset.reference]);
 remaining();
 assert.deepEqual(faults,[]);
 console.log('opaque comparison, red pixels in text band and elsewhere:',reference);
 assert.match(result,/^ok-257-360-\d+-\d+-\d+-\d+-\d+-0$/);
 assert.match(reference,/^\d+-0$/);
 console.log('single hidden scaled sheet, heading, two lines, raster, vector blob, excluded red pixels:',result);
}finally{
 await browser?.close();
 fs.rmSync(dir,{recursive:true,force:true});
}
})().catch(error=>{console.error(error);process.exitCode=1});
