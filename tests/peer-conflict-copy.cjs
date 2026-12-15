'use strict';
// One offline editor, simulated room messages, real photo storage and reread.
// Run after python3 -B build.py --macos. Do not start an installed application.
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const seed={version:1,template:'november',org:'模拟单位',branch:'测试部门',stem:'DEMO',to:'联测组',seq:'013',
 subject:'合成验收',body:'共同底稿',closing:'请核对。',level:'普通',date:'2026-01-02',signDate:'2026-01-02',
 numberMonth:'01',numberYear:'2026',mode:'both',footerMode:'standard',salute:'auto',agent:'',receiver:'',
 sync:true,embed:false,attachment:'',blocks:[]};
const html=path.resolve(process.argv[2]||'dist/macos/LetterAssistant.html');
const exe=process.env.PEER_HEADLESS;
if(exe)assert(/^chrome[-_]headless[-_]shell(\.exe)?$/.test(path.basename(exe)));
function stub(){
 const t=window.trial={commands:[],pins:0,answers:[]};
 window.confirm=()=>t.answers.shift()??true;
 window.webkit={messageHandlers:{letterPeer:{async postMessage(value){
  const f=JSON.parse(value);
  if(f.cmd==='host')t.draft=f.draft;
  if(f.cmd!=='attach')t.commands.push([f.cmd,f.serial,f.choice,f.key]);
  return true;
 }}}};
 t.send=e=>letterPeers.receive(JSON.stringify(e));
 t.count=cmd=>t.commands.filter(row=>row[0]===cmd).length;
 t.photoDraft=seed=>{
  const canvas=document.createElement('canvas');canvas.width=canvas.height=192;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(192,192);
  let state=37;
  for(let n=1;n<=4;n++){
   for(let i=0;i<pixels.data.length;i++)pixels.data[i]=i%4===3?255:(state=Math.imul(state,1664525)+1013904223|0)>>>24;
   ctx.putImageData(pixels,0,0);
   seed.blocks.push({kind:'photo',caption:'合成图-'+n,trade:'',place:'',drawing:'',problem:'',advice:'',
    pics:[{w:192,h:192,url:canvas.toDataURL('image/png')}]});
  }
  if(!photoDrafts.large(seed))throw Error('expected large synthetic letter');
  return seed;
 };
 t.identity=async d=>{
  const photos=[];
  for(const b of d.blocks)for(const p of b.pics)photos.push([b.caption,await filing.digest(photoSource(p.url))]);
  return {body:d.body,photos};
 };
 t.records=async()=>{
  await photoDrafts.flush();
  const rows=await photoDrafts.list(),out=[];
  for(const row of rows)out.push({pinned:row.pinned,...await t.identity(await photoDrafts.read(row.id,row.revision))});
  return out;
 };
}
async function check(p){
 await p.addInitScript(stub);
 await p.goto(pathToFileURL(html).href);
 await p.waitForFunction(()=>window.letterPeers&&!pending&&document.querySelector('.paper'));
 const original=await p.evaluate(async d=>{
  const t=trial;restore(t.photoDraft(d));revision++;remember();await photoDrafts.flush();
  if(savedRevision!==revision)throw Error('synthetic setup failed');
  $('peerButton').click();$('peerName').value='合成甲';$('peerHost').click();
  return t.identity(getDraft());
 },seed);
 assert.equal(new Set(original.photos.map(x=>x[1])).size,4);
 await p.waitForFunction(()=>trial.draft&&trial.count('host')===1);
 await p.evaluate(()=>{
  const t=trial,self={id:'a'.repeat(64),name:'合成甲',host:true},other={id:'b'.repeat(64),name:'合成乙'};
  t.status={event:'status',phase:'host',mode:'host',self,people:[self,other],rev:1,room:'ABCD-0123',
   rooms:[],pending:[],conflicts:[],choiceKey:'',serial:0,in:0,out:0};
  t.send(t.status);
  $('body').value='本机未合并稿';$('body').dispatchEvent(new Event('input',{bubbles:true}));
 });
 await p.waitForFunction(()=>trial.count('edit')===1);
 const local=await p.evaluate(async()=>{
  const t=trial;remember();await photoDrafts.flush();
  const save=photoDrafts.save;
  photoDrafts.save=function(d,l,pin){
   if(pin){
    t.pins++;
    if(t.refuse)return Promise.reject(new Error('synthetic capacity limit'));
    if(t.pause)return new Promise(ok=>{t.release=()=>ok(save.call(this,d,l,pin))});
   }
   return save.apply(this,arguments);
  };
  t.refuse=true;
  Object.assign(t.status,{serial:1,rev:2,dirty:true,choiceKey:'one',
   conflicts:[{field:'正文',local:'本机未合并稿',remote:'另一端正文'}]});
  t.send(t.status);
  return t.identity(getDraft());
 });
 assert.equal(local.body,'本机未合并稿');assert.deepEqual(local.photos,original.photos);
 const adopt=p.getByRole('button',{name:'采用对方的',exact:true});
 const counts=()=>p.evaluate(()=>[trial.pins,trial.count('resolve'),trial.count('restore')]);
 await p.evaluate(()=>{trial.answers.push(false)});
 await adopt.click();assert.deepEqual(await counts(),[0,0,0]);
 await adopt.click();
 assert.deepEqual(await counts(),[1,0,0],'The editor sent a replacement without a recoverable local copy');
 assert.deepEqual(await p.evaluate(()=>trial.identity(getDraft())),local);
 assert.match(await p.locator('.peerAlert').textContent(),/未替换|未更改/);
 console.log('PASS cancelled and rejected replacement, four photos unchanged');
 await p.evaluate(()=>{trial.refuse=false;trial.pause=true});
 await adopt.click();
 await p.waitForFunction(()=>trial.release);
 await p.evaluate(()=>{
  const t=trial;t.send({...t.status,phase:'offline'});t.send(t.status);
  t.release();t.pause=false;
 });
 await p.evaluate(()=>photoDrafts.flush());
 assert.deepEqual(await counts(),[2,0,0],'A delayed copy authorized an old decision after reconnect');
 console.log('PASS stale copy after disconnection');
 await adopt.click();
 await p.waitForFunction(()=>trial.count('resolve')===1);
 assert.deepEqual(await counts(),[3,1,0]);
 await p.evaluate(async()=>{
  const t=trial;
  t.send({event:'draft',seen:'fresh',serial:1,rev:2,draft:{...t.draft,body:'另一端正文'}});
  Object.assign(t.status,{dirty:false,conflicts:[],choiceKey:''});t.send(t.status);
  remember();await photoDrafts.flush();
 });
 assert.equal(await p.evaluate(()=>trial.count('seen')),1);
 const rows=await p.evaluate(()=>trial.records());
 const pinned=rows.find(r=>r.pinned&&r.body===local.body);
 assert.deepEqual(pinned,{pinned:true,...local});
 assert.deepEqual(rows.find(r=>!r.pinned),{pinned:false,...original,body:'另一端正文'});
 console.log('PASS adopted text and local copy reopened with all four captions and hashes');
 await p.locator('.peerHistory').click();
 await p.evaluate(()=>{
  const t=trial;t.refuse=true;
  t.send({event:'history',entries:[{actor:t.status.self,time:'08:00:00',own:true,count:1,token:'old',
   changes:[{name:'主题',before:'旧',after:'新'}]}]});
 });
 await p.getByRole('button',{name:'恢复这次修改前的内容'}).click();
 assert.deepEqual(await counts(),[4,1,0]);
 assert.deepEqual(await p.evaluate(()=>trial.identity(getDraft())),{...original,body:'另一端正文'});
 console.log('PASS rejected history rollback, current draft preserved');
}
(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:exe,
  args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run']});
 try{
  const ctx=await browser.newContext({offline:true,acceptDownloads:false,serviceWorkers:'block'});
  const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(5000);
  p.on('pageerror',e=>errors.push(e.name));
  p.on('dialog',d=>{errors.push('unexpected dialog');d.dismiss()});
  await ctx.route(/^https?:/i,r=>{errors.push('unexpected network request');return r.abort()});
  await check(p);assert.deepEqual(errors,[]);await ctx.close();
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,400));process.exitCode=1});
