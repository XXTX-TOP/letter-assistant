'use strict';
// Loaded only by the pinned runtime's test entry. No test flags, debug port,
// renderer bridge or automation code is shipped in the package.
require('../hosted-only.cjs');
const {app,session}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const root='/opt/letter-assistant-preview/resources/app';
const stage=process.argv.at(-1),out=path.join(process.env.RUNNER_TEMP,'linux-evidence');
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const meta=JSON.parse(fs.readFileSync('/usr/share/doc/letter-assistant-preview/build.json','utf8'));
assert.ok(['write','restore'].includes(stage));
assert.equal(meta.arch,process.arch==='x64'?'amd64':'arm64');
assert.equal(meta.commit,process.env.GITHUB_SHA);
assert.equal(meta.editor,digest(root+'/index.html'));
assert.equal(process.versions.electron,meta.runtime);
assert.equal(digest(process.execPath),digest('/opt/letter-assistant-preview/electron'));
fs.mkdirSync(out,{recursive:true});
const bailout=error=>{console.error(error);app.exit(1)};
setTimeout(()=>bailout('Timed out at '+stage),65000).unref();
async function testPage(stage){
 await songReady;await document.fonts.ready;
 const check=(ok,reason)=>{if(!ok)throw new Error(reason)};
 check(!globalThis.require&&!globalThis.process&&isSecureContext,'renderer isolation');
 check(!!document.querySelector('.paper')&&typeof window.letterFinishWrites==='function','editor failed to start');
 const text='本文件仅供离线测试。\n一、安排\n明日检查设备。';
 function photos(i){
  const c=document.createElement('canvas');c.width=180;c.height=120;
  const ctx=c.getContext('2d');ctx.fillStyle='rgb('+i*42+',40,120)';ctx.fillRect(0,0,c.width,c.height);
  return {url:c.toDataURL('image/png'),w:c.width,h:c.height};
 }
 const groups=[1,2,3,4].map(n=>({kind:'photo',trade:'',drawing:'',place:'',problem:'',advice:'',
  caption:'图注'+n,pics:[photos(n)]}));
 if(stage==='write'){
  const next=validDraft({...getDraft(),subject:'离线测试函',org:'合成单位',to:'合成收文单位',seq:'123',
    embed:false,body:text,blocks:groups});
  restore(next);
  $('body').dispatchEvent(new Event('input',{bubbles:true}));
  remember();
  await photoDrafts.flush();
 }else{
  for(let i=0;i<100&&$('subject').value!=='离线测试函';i++)await new Promise(r=>setTimeout(r,40));
 }
 const draft=getDraft();
 check(draft.subject==='离线测试函'&&draft.body===text,'draft content');
 check(draft.blocks.length===4&&draft.blocks.every((b,i)=>b.caption===groups[i].caption&&
  b.pics[0].url===groups[i].pics[0].url),'four pictures and captions');
 const word=await docx(model(),'fallback');
 const pkg=await wordArchive.open(new File([word],'合成测试.docx',{type:word.type}));
 check(pkg.paths.filter(p=>p.startsWith('word/media/')).length===4,'missing photos in docx');
 const content=pkg.doc.documentElement.textContent;
 check(content.includes('离线测试函')&&groups.every(g=>content.includes(g.caption)),'docx reopen');
 const answer=await window.letterFinishWrites();
 check(!answer,answer);
 const link=document.createElement('a'),u=URL.createObjectURL(word);
 link.download='合成测试.docx';link.href=u;document.body.append(link);link.click();
 const report={stage,pages:document.querySelectorAll('.paper').length,pictures:groups.length,
  wordBytes:word.size,draftBody:draft.body,worker:exportThread.running};
 return report;
}
app.on('browser-window-created',(_,win)=>{
 const wc=win.webContents,errors=[];
 wc.on('console-message',(_,details)=>{if(details.level==='error')errors.push(details.message.slice(0,180))});
 wc.on('render-process-gone',(_,why)=>bailout(why));
 wc.on('did-fail-load',(_,code,detail)=>bailout([code,detail]));
 wc.once('did-finish-load',async()=>{
  try{
   assert.equal(wc.getURL(),'letterapp://editor/index.html');
   const last=wc.getLastWebPreferences();
   assert.ok(last.sandbox&&!last.nodeIntegration&&last.contextIsolation&&last.webSecurity);
   const file=path.join(out,stage+'.docx');
   const saved=new Promise((resolve,reject)=>session.defaultSession.once('will-download',(e,item,from)=>{
    if(e.defaultPrevented||from!==wc){reject(Error('unexpected save origin'));return}
    item.setSavePath(file);
    item.once('done',(_,state)=>state==='completed'?resolve():reject(Error(state)));
   }));
   const report=await wc.executeJavaScript('('+testPage.toString()+')('+JSON.stringify(stage)+')',true);
   await saved;
   assert.ok(report.worker&&report.pages>0);
   assert.equal(fs.statSync(file).size,report.wordBytes);
   assert.deepEqual(errors,[]);
   console.log('installed editor',JSON.stringify({...report,sha256:digest(file)}));
   win.close();
  }catch(e){console.error(errors);bailout(e)}
 });
});
require(root+'/main.cjs');
