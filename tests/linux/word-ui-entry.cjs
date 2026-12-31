'use strict';
// Like installed.cjs, load the unmodified production entry in the pinned runtime.
// Only seed the form and observe the result here. Native modal dialogs block the
// main process, so a different process supplies ALL pointer and keyboard events.
require('../hosted-only.cjs');
const {app,session}=require('electron');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {once}=require('node:events');
const home=process.env.HOME,sample=path.basename(home),pkg=path.join(home,'../pkg');
assert.ok(['plain','photos'].includes(sample)&&/^:\d+$/.test(process.env.DISPLAY));
const root=path.join(pkg,'opt/letter-assistant-preview/resources/app');
const meta=JSON.parse(fs.readFileSync(path.join(pkg,'usr/share/letter-assistant-preview/build.json')));
assert.equal(meta.commit,process.env.GITHUB_SHA);
assert.equal(meta.runtime,process.versions.electron);
const digest=data=>createHash('sha256').update(data).digest('hex');
assert.equal(meta.editor,digest(fs.readFileSync(root+'/index.html')));
app.setPath('downloads',path.join(home,'Downloads'));

async function seed(photos){
 await songReady;
 await document.fonts.ready;
 if(globalThis.require||globalThis.process||!isSecureContext)throw Error('renderer isolation');
 const subject=photos?'关于园区巡查记录复核的函':'关于园区巡查安排的函';
 const body=[
  '本函为合成示例，仅用于导出验证。','请复核东区步道的巡查范围。',
  '请标记西区广场的巡查点位。','请核对记录中的区域和编号。',
  '请将两处核对结果分别登记。','请于周五前反馈核对情况。'
 ];
 const blocks=(photos?['东区步道','西区广场']:[]).map((place,i)=>{
  const c=document.createElement('canvas');
  c.width=960;c.height=1280;
  const g=c.getContext('2d');
  g.fillStyle=i?'#236b61':'#30518a';g.fillRect(0,0,c.width,c.height);
  g.fillStyle='#fff';g.font='bold 76px sans-serif';g.fillText(place,72,160);
  g.font='52px sans-serif';g.fillText('巡查示意图 0'+(i+1),72,260);
  for(let j=0;j<6;j++)g.fillRect(72,380+125*j,110+(j+1)*(i?98:70),82);
  // Full-height portrait with a two-line caption. Avoid relying on rounding at
  // the two-images-per-page threshold in the desktop paginator.
  const caption='图'+(i+1)+'　'+place+'巡查示意图（合成）。请按本图标出的区域逐项复核巡查位置、记录编号及对应的现场说明。';
  return {kind:'photo',trade:'',drawing:'',place:'',problem:'',advice:'',caption,
   pics:[{url:c.toDataURL('image/png'),w:c.width,h:c.height}]};
 });
 restore(validDraft({...getDraft(),template:'legacy',mode:'both',footerMode:'standard',subject,
  org:'合成项目服务中心',branch:'',to:'示例巡查组',stem:'TEST',seq:'123',embed:false,date:'2026-01-12',sync:true,
  body:body.join('\n'),blocks}));
 $('body').dispatchEvent(new Event('input',{bubbles:true}));
 remember();await photoDrafts.flush();await document.fonts.ready;
 render();
 const pages=[...$('sheets').querySelectorAll('.paper')];
 if(pages.length!==1+blocks.length||!body.every(line=>pages[0].textContent.includes(line))||
    pages[0].querySelector('.pics img'))throw Error('unexpected text page: '+pages.length);
 for(const [i,b] of blocks.entries()){
  const page=pages[i+1],img=page.querySelectorAll('.pics img');
  if(img.length!==1||page.querySelector('.caption')?.textContent!==b.caption)
   throw Error('unexpected attachment page '+(i+2));
  img[0].loading='eager';await img[0].decode();
 }
 return {subject,body,previewPages:pages.length,captions:blocks.map(b=>b.caption),
  images:blocks.map(b=>b.pics[0].url.split(',')[1])};
}
function emit(key,data){
 const file=path.join(home,key+'.json');
 fs.writeFileSync(file+'.tmp',JSON.stringify(data));
 fs.renameSync(file+'.tmp',file);
}
function fail(error){console.error(error);app.exit(1)}
app.once('browser-window-created',(_,win)=>{
 const wc=win.webContents;
 wc.on('render-process-gone',(_,why)=>fail(why));
 wc.on('did-fail-load',(_,code,detail)=>fail([code,detail]));
 wc.once('did-finish-load',async()=>{
  try{
   assert.equal(wc.getURL(),'letterapp://editor/index.html');
   const prefs=wc.getLastWebPreferences();
   assert.ok(prefs.sandbox&&!prefs.nodeIntegration&&prefs.contextIsolation&&prefs.webSecurity);
   if(!win.isVisible())await once(win,'show');
   await require('./enter-editor.cjs').enter(wc);
   const spec=await wc.executeJavaScript('('+seed.toString()+')('+(sample==='photos')+')',true);
   spec.images=spec.images.map(data=>digest(Buffer.from(data,'base64')));
   assert.equal(await wc.executeJavaScript('model().embed'),false);
   const initial=await wc.executeJavaScript('JSON.stringify(getDraft())');
   const receipt=async saved=>{
    const state=await wc.executeJavaScript(`(async()=>{
     const deadline=performance.now()+8000;
     while($('export').disabled||filing.pending){
      if(performance.now()>deadline)throw Error('export receipt timeout');
      await new Promise(r=>setTimeout(r,20));
     }
     await filing.flush();
     const rows=await filing.summary();
     // The Linux public editor rewrites the prefix in neutral_assets.source.
     return {numbers:JSON.parse(localStorage.getItem('letter.rc2.document.numbers.1')||'[]'),
      companyLedger:localStorage.getItem('bfwy.document.numbers.1'),
      rows:rows.map(({number,title,mode,sha,bytes,name})=>({number,title,mode,sha,bytes,name})),
      failed:filing.failures.size,message:$('flash').textContent};
    })()`);
    assert.equal(state.failed,0);
    assert.equal(state.companyLedger,null);
    assert.equal(state.rows.length,Number(saved));
    assert.equal(state.numbers.length,Number(saved));
    if(!saved){
     assert.match(state.message,/已取消另存 Word/);
     return {registered:0,archives:0};
    }
    const [row]=state.rows;
    assert.equal(row.mode,'saved');
    assert.ok(row.number&&row.title);
    assert.deepEqual(state.numbers,[[row.number,row.title]]);
    assert.match(state.message,/Word 文件已保存/);
    return {registered:1,archives:1,sha:row.sha,bytes:row.bytes,name:row.name};
   };
   const position=async()=>{
    const rect=await wc.executeJavaScript(`(()=>{
     const button=$('export'),r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
     if(button.disabled||!button.contains(document.elementFromPoint(x,y)))throw Error('export not clickable');
     return {x:Math.floor(x),y:Math.floor(y),w:innerWidth,h:innerHeight,dpr:devicePixelRatio};
    })()`);
    assert.equal(rect.dpr,1);
    return {window:win.getNativeWindowHandle().readUInt32LE(0),rect};
   };
   // Wait for a genuine X11 pointer move onto the button. Never click via JS.
   const observe=async key=>{
    while(!fs.existsSync(path.join(home,key+'.moved')))await new Promise(r=>setTimeout(r,20));
    const hit=await wc.executeJavaScript("!$('export').disabled && $('export').matches(':hover')");
    if(key==='save-hover')permitted=true;
    emit(key,{hit});
   };
   // Only a confirmed file choice can initiate a Chromium transfer. Never
   // replace or invoke the native picker from this test.
   let count=0,permitted=false;
   session.defaultSession.on('will-download',(event,item,from)=>{
    try{
     assert.ok(permitted,'unexpected download before save');
     assert.equal(from,wc);assert.equal(++count,1);
     assert.ok(!event.defaultPrevented);
     assert.ok(item.getFilename().endsWith('.docx'));
     item.once('done',(_,state)=>{
      const bytes=item.getReceivedBytes();
      receipt(true).then(proof=>emit('done',{state,received:bytes,...proof})).catch(fail);
     });
    }catch(error){fail(error)}
   });
   for(let page=spec.previewPages;page>0;page--){
    await wc.executeJavaScript("$('sheets').querySelectorAll('.paper')["+(page-1)+"].scrollIntoView({block:'center',behavior:'instant'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
    emit('page'+page,{});
    while(!fs.existsSync(path.join(home,'shot'+page)))await new Promise(r=>setTimeout(r,25));
   }
   emit('ready',{...spec,...await position(),commit:meta.commit,editor:meta.editor,runtime:meta.runtime,arch:meta.arch});
   await observe('cancel-hover');
   while(!fs.existsSync(path.join(home,'cancel.picked')))await new Promise(r=>setTimeout(r,15));
   const canceled=await receipt(false);
   assert.equal(count,0);
   assert.equal(await wc.executeJavaScript('JSON.stringify(getDraft())'),initial);
   emit('cancelled',{...await position(),...canceled,transfers:count});
   await observe('save-hover');
  }catch(error){fail(error)}
 });
});
require(root+'/main.cjs');
