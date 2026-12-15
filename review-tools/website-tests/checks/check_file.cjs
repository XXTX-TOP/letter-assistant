'use strict';
// Read verified copies only. The two-file preview may be omitted to test the original HTML by itself.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const exe=fs.realpathSync(process.env.HEADLESS_EXECUTABLE || '');
assert.match(path.basename(exe),/^(chrome-headless-shell|headless_shell)(\.exe)?$/i);
const inspect=(p,h)=>{
 const file=fs.realpathSync(p);
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),h);
 return pathToFileURL(file).href;
};
const editor=inspect(process.argv[2],'65f89d2516a87edc756976c37ec7b56032cca025b5b006183b2a318d890ae966');
const home=process.argv[3]&&inspect(process.argv[3],'f04e72dbfd8243df7ec9837c276ff94142f800d4393507a9df9feae7d34a1527');
(async()=>{
 const browser=await chromium.launch({executablePath:exe,headless:true,args:[
   '--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND'
 ]});
 try{
  const profile=await browser.newContext({offline:true,permissions:[],serviceWorkers:'block',acceptDownloads:false});
  const denied=[],requests=[],errors=[];
  await profile.route('**/*',r=>{
   const req=r.request();
   if(req.method()==='GET'&&req.resourceType()==='document'&&[editor,home].includes(req.url()))return r.continue();
   denied.push(req.resourceType());
   return r.abort();
  });
  await profile.routeWebSocket('**/*',s=>{denied.push('socket');s.close()});
  const p=await profile.newPage();
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.name));
  p.on('request',r=>{
   if(r.url()===editor||r.url()===home)requests.push(r.url()===editor?'editor':'home');
   else if(!/^(blob:|data:)/.test(r.url()))denied.push(r.resourceType());
  });
  await p.goto(home||editor);
  if(home)await Promise.all([p.waitForURL(editor),p.locator('a[href="./editor/index.html"]').click()]);
  assert.equal(await p.evaluate(()=>navigator.onLine),false);
  await p.locator('#subject').fill('关于离线演示的函');
  await p.locator('#body').fill('本次核对仅使用虚构资料。');
  await p.waitForFunction(()=>document.querySelector('#sheets').textContent.includes('本次核对仅使用虚构资料。'));
  assert.deepEqual(requests,home?['home','editor']:['editor']);
  assert.deepEqual(denied,[]);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({timeUTC:new Date().toISOString(),browser:browser.version(),offlineFromStart:true,
    scheme:'file',requests,unexpected:denied,pageErrors:errors,syntheticLivePreview:true},null,2));
  await profile.close();
 }finally{
  await browser.close();
 }
})().catch(e=>{console.error(e.message.slice(0,450));process.exitCode=1});
