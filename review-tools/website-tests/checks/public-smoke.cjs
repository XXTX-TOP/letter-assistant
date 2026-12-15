'use strict';
// Isolated CLI, synthetic letter only. Public GitHub Pages over HTTPS. No account or persistent profile.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');

const path = require('node:path');
const { chromium } = require('playwright-core');


const destination = path.resolve(process.argv[2] || 'output/public-site');
const exe = fs.realpathSync(process.env.HEADLESS_EXECUTABLE || '');
assert.match(path.basename(exe),/^(chrome-headless-shell|headless_shell)(\.exe)?$/i);
fs.mkdirSync(destination,{recursive:true});
const dig = data => crypto.createHash('sha256').update(data).digest('hex');
const text = {
  subject:'关于核对演示样表的函',to:'示例收文组',seq:'037',date:'2026-09-08',
  body:'请核对合成样表中的第一行。\n复核完成后请回复示例工作组。',
  closing:'感谢配合。',org:'示例服务单位',branch:'文档演示组',stem:'DEMO'
};
const prefix='/letter-assistant/';
const approved = new Map([
 [prefix,'index.html'],[prefix+'editor/','editor/index.html'],[prefix+'LICENSE.txt','LICENSE.txt']
]);
const origin='https://xxtx-top.github.io';
const siteHash=process.argv[3]||'38302aa5123f534f02e9d6c3c08c9a9b271c4e70be870fd6986f1bbde2802438';
assert.ok(['38302aa5123f534f02e9d6c3c08c9a9b271c4e70be870fd6986f1bbde2802438','7ba56237861cfec61d0a5c7d85ac74cfc12d3a33b96a76ef6f0dd98d69912b38'].includes(siteHash));
const editorHash='65f89d2516a87edc756976c37ec7b56032cca025b5b006183b2a318d890ae966';

const report={
 time:new Date().toISOString(), tool:require('playwright-core/package.json').version,
 origin,siteHash,editorHash,requests:[],responses:[],blocked:[],
 http:[],errors:[],dialogs:[],policyViolations:[],viewports:[],checks:[],downloads:[]
};
let phase='startup';
async function verifyServed(page,response,route,expected) {
 assert.equal(response.status(),200,'real GET');
 assert.equal(response.url(),origin+route,'unexpected redirect');
 assert.equal(response.fromServiceWorker(),false);
 assert.equal(response.request().redirectedFrom(),null);
 assert.match(response.headers()['content-type'],/^text\/html/);
 if(route===prefix+'editor/'){
   // Chromium evicts a document this large from its inspector cache.
   // Check the real navigation size here. Hash the complete HTTPS body separately.
   await page.waitForLoadState('load',{timeout:125000});
   assert.equal(await response.finished(),null);
   const timing=await page.evaluate(()=>{
     const n=performance.getEntriesByType('navigation')[0];
     return {bytes:n.decodedBodySize,compressedBytes:n.encodedBodySize,loadMs:Math.round(n.responseEnd),url:n.name};
   });
   assert.equal(timing.url,origin+route);
   assert.equal(timing.bytes,28946684);
   assert.ok(timing.compressedBytes>0);
   report.http.push({phase,method:'GET',route,status:response.status(),...timing,etag:response.headers().etag});
   return;
 }
 const data=await response.body(), hash=dig(data);
 report.http.push({phase,method:'GET',route,status:response.status(),sha256:hash,bytes:data.length});
 assert.equal(hash,expected,'fetched content has changed');
}
async function session(browser,width,height,mobile=false) {
 const context=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,
   locale:'zh-CN',serviceWorkers:'block',acceptDownloads:true,permissions:[],colorScheme:mobile?'dark':'light'});
 await context.route('**/*',route=>{
   const req=route.request(), u=new URL(req.url());
   const valid=u.origin===origin && approved.has(u.pathname) && !u.search && !u.hash &&
     req.method()==='GET' && !req.postDataBuffer() && req.resourceType()==='document';
   if(valid)return route.continue();
   report.blocked.push({phase,method:req.method(),type:req.resourceType(),scheme:u.protocol});
   return route.abort();
 });
 // Never open a real WebSocket. Same-origin XHR/beacons also fail the assertion above.
 await context.routeWebSocket('**/*',socket=>{report.blocked.push({phase,type:'socket'});socket.close()});
 await context.addInitScript(()=>{
   const violations=[];
   window.__la07Violations=violations;
   addEventListener('securitypolicyviolation',e=>violations.push(e.violatedDirective));
 });
 const page=await context.newPage();
 page.setDefaultTimeout(12000); page.setDefaultNavigationTimeout(125000);
 page.on('pageerror',e=>report.errors.push({phase,name:e.name,message:e.message.slice(0,130)}));
 page.on('request',r=>{
   const u=new URL(r.url());
   if(!['data:','blob:'].includes(u.protocol))
    report.requests.push({phase,method:r.method(),type:r.resourceType(),route:u.origin===origin&&approved.has(u.pathname)?u.pathname:'external-or-unknown',hasBody:!!r.postDataBuffer()});
 });
 page.on('dialog',async d=>{report.dialogs.push({phase,type:d.type()});await d.dismiss()});
 page.on('response',r=>{const u=new URL(r.url());if(u.origin===origin)report.responses.push({phase,route:u.pathname,status:r.status()})});
 return {page,context};
}
async function inspect(page,stage,selectors){
 const state=await page.evaluate(({stage,selectors})=>{
   const size={stage,width:innerWidth,height:innerHeight,docWidth:document.documentElement.scrollWidth};
   const fields=selectors.map(sel=>{
     const el=document.querySelector(sel);
     if(!el)return {sel,missing:true};
     const rect=el.getBoundingClientRect();
     return {sel,x:Math.round(rect.x),y:Math.round(rect.y),w:Math.round(rect.width),h:Math.round(rect.height),
       shown:el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden',
       withinWidth:rect.x>=-1&&rect.right<=innerWidth+1};
   });
   return {...size,fields,violations:window.__la07Violations||[]};
 },{stage,selectors});
 report.viewports.push(state);
 report.policyViolations.push(...state.violations);
 return state;
}
async function visit(page,route) {
 const response=await page.goto(origin+route,{waitUntil:'domcontentloaded'});
 await verifyServed(page,response,route,siteHash);
}
async function fromHome(page){
 await visit(page,prefix);
 const navigation=['h1','a[href="./editor/"]','a[href*="/releases"]','nav a:last-child','a[href="./LICENSE.txt"]'];
 const intro=await inspect(page,phase+'-home',navigation);
 assert.ok(intro.docWidth<=intro.width+1&&intro.fields.every(f=>f.shown&&f.withinWidth));
 assert.ok(intro.fields.slice(1).every(f=>f.h>=44),'tap target');
 assert.equal(await page.locator('script,iframe,input,form').count(),0);
 await page.screenshot({path:path.join(destination,phase+'-home.png'),animations:'disabled',fullPage:true});
 const order=await page.locator('a').evaluateAll(links=>links.map(a=>a.getAttribute('href')));
 for (const expected of order){
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('href')),expected,'keyboard order');
 }
 assert.equal(page.context().pages().length,1);
 await page.evaluate(()=>window.scrollTo(0,0));
 if(phase==='mobile'){
   const previous=page.viewportSize();
   await page.setViewportSize({width:320,height:650});
   const narrow=await inspect(page,'narrow-home',navigation);
   assert.ok(narrow.docWidth<=narrow.width+1&&narrow.fields.every(f=>f.shown&&f.withinWidth));
   await page.setViewportSize(previous);
 }
 const link=page.locator('a[href="./editor/"]');
 const [served]=await Promise.all([page.waitForResponse(origin+prefix+'editor/',{timeout:125000}),link.click({timeout:125000})]);
 await verifyServed(page,served,prefix+'editor/',editorHash);
 await page.locator('#subject').waitFor({state:'visible'});
 return inspect(page,phase+'-entry',['#subject','#body','#save','#export','#look','#open','#sheets']);
}
async function offline(page,context){
 await context.setOffline(true);
 assert.equal(await page.evaluate(()=>navigator.onLine),false);
 report.checks.push(phase+' browser offline after load');
}
async function download(page,button,file){
 const result=path.join(destination,file);
 assert.ok(!fs.existsSync(result));
 const [d]=await Promise.all([page.waitForEvent('download'),page.locator(button).click()]);
 assert.equal(await d.failure(),null);
 assert.ok(d.suggestedFilename().endsWith(path.extname(file)));
 await d.saveAs(result);
 const bytes=fs.readFileSync(result);
 report.downloads.push({phase,file,bytes:bytes.length,sha256:dig(bytes)});
 return result;
}
async function waitPreview(page,needle){
 await page.waitForFunction(token=>document.getElementById('sheets').textContent.replace(/\s+/g,'').includes(token),needle);
}
async function checkDraft(page){
 for(const [id,value] of Object.entries(text))assert.equal(await page.locator('#'+id).inputValue(),value,id);
 assert.equal(await page.locator('#embed').isChecked(),false);
 await waitPreview(page,text.body.split('\n')[1]);
}
async function detail(page){
 if(!(await page.locator('#more').evaluate(el=>el.open)))await page.locator('#more > summary').click();
}
async function run(browser) {
 phase='desktop';
 const {page,context}=await session(browser,1366,840);
 const wide=await fromHome(page);
 assert.ok(wide.docWidth<=wide.width+1&&wide.fields.filter(f=>f.sel!=='#look').every(f=>f.shown&&f.withinWidth));
 phase='online-typing';
 assert.equal(await page.evaluate(()=>navigator.onLine),true);
 for (const [id,value] of Object.entries(text)){
  if(id==='body'){
   await waitPreview(page,text.subject);
   report.checks.push('online synthetic input and preview without offsite requests');
   phase='online-edit';
  }
  if(id==='org')await detail(page);
  await page.locator('#'+id).fill(value);
 }
 await page.locator('#embed').uncheck();
 await checkDraft(page);
 await waitPreview(page,text.subject);
 await page.locator('#subject').focus();
 await page.locator('#subject').scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(destination,'synthetic-page.png'),animations:'disabled'});
 report.checks.push('desktop input and live preview');
 phase='save-draft';
 const file=await download(page,'#save','sample.draft.json');
 const values=JSON.parse(fs.readFileSync(file,'utf8'));
 for(const [id,value] of Object.entries(text))assert.equal(values[id],value,id);
 assert.equal(values.embed,false);
 report.checks.push('saved JSON matches every entered field, no font embedding');
 phase='export-docx';
 await download(page,'#export','sample.docx');
 report.checks.push('online DOCX export without upload');
 await offline(page,context);
 await checkDraft(page);
 phase='reconnect';
 await context.setOffline(false);
 await page.waitForFunction(()=>navigator.onLine);
 await checkDraft(page);
 report.checks.push('online again, synthetic input intact');
 report.policyViolations.push(...await page.evaluate(()=>window.__la07Violations));
 await context.close();
 phase='mobile';
 const small=await session(browser,390,844,true);
 const phone=await fromHome(small.page);
 assert.ok(phone.docWidth<=phone.width+1&&phone.fields.every(f=>f.shown&&f.withinWidth));
 const fresh=small.page;
 assert.equal(await fresh.locator('#subject').inputValue(),'');
 phase='offline-reopen';
 await offline(fresh,small.context);
 const [chooser]=await Promise.all([fresh.waitForEvent('filechooser'),fresh.locator('#open').click()]);
 await chooser.setFiles(file);
 await fresh.waitForFunction(expected=>document.querySelector('#subject').value===expected,text.subject);
 await checkDraft(fresh);
 report.checks.push('independent mobile context, no stored copy, JSON reopened offline');
 phase='mobile-preview';
 await fresh.locator('#look').click();
 await fresh.waitForFunction(()=>document.querySelector('#sheets').getBoundingClientRect().top<innerHeight);
 await waitPreview(fresh,text.subject);
 await fresh.locator('#flash').waitFor({state:'hidden'});
 await fresh.screenshot({path:path.join(destination,'synthetic-mobile.png'),animations:'disabled'});
 await fresh.locator('#edit').click();
 await fresh.locator('#body').fill(text.body+'\n已在演示副本中复核。');
 await waitPreview(fresh,'已在演示副本中复核。');
 report.checks.push('mobile preview, return to input and edit');
 phase='bad-json';
 const [bad]=await Promise.all([fresh.waitForEvent('filechooser'),fresh.locator('#open').click()]);
 await bad.setFiles({name:'incomplete.草稿.json',mimeType:'application/json',buffer:Buffer.from('{"version":')});
 await fresh.waitForFunction(()=>document.getElementById('flash').textContent.includes('无法读取此文件'));
 await waitPreview(fresh,'已在演示副本中复核。');
 assert.equal(await fresh.locator('#body').inputValue(),text.body+'\n已在演示副本中复核。');
 assert.equal(await fresh.locator('#subject').inputValue(),text.subject);
 assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),values);
 report.checks.push('malformed JSON refused, unsaved changes intact, original JSON unchanged');
 report.policyViolations.push(...await fresh.evaluate(()=>window.__la07Violations));
 await small.context.close();
 assert.equal(report.requests.length,4,'only two landing and two editor GETs expected');
 assert.ok(report.responses.every(r=>r.status===200));
}
(async()=>{
 let browser;
 try {


   browser=await chromium.launch({headless:true,executablePath:exe,args:[
    '--disable-background-networking','--disable-component-update','--disable-sync',
    '--disable-default-apps','--disable-domain-reliability'
   ]});
   report.browser=browser.version();
   await run(browser);
   assert.deepEqual(report.blocked,[]);
   assert.deepEqual(report.errors,[]);
   assert.deepEqual(report.policyViolations,[]);
   assert.deepEqual(report.dialogs,[]);
   assert.ok(report.requests.every(x=>x.method==='GET'&&!x.hasBody&&x.type==='document'&&x.route.startsWith(prefix)));
   assert.ok(report.http.length===4&&report.http.every(x=>x.status===200));
   report.passed=true;
 }catch(e){
   report.passed=false;
   report.failedAt=phase;
   console.error(String(e).split('\n').filter(x=>!x.includes('<launching>')).join('\n').slice(0,1250),e.stack?.split('\n').filter(x=>x.includes('public-smoke.cjs')).slice(-2));
   process.exitCode=1;
 }finally{
   if(browser)await browser.close();

   fs.writeFileSync(path.join(destination,'smoke.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
   console.log('checked',report.browser||'no browser',phase,report.passed,'requests',report.http.length,'blocked',report.blocked.length,'errors',report.errors.length);
 }
})();
