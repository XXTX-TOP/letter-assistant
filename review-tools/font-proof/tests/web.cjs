'use strict';
// A single isolated letter, using Playwright's headless shell. No live origin,
// local machine fonts, account data, installed browser profile, or local service.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto'),{chromium}=require('playwright-core');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../../..'),out=path.resolve(process.argv[2]);
const candidate=fs.readFileSync(path.join(root,'dist/PagesFonts.html'),'utf8');
const raw=name=>fs.readFileSync(path.join(root,'fonts',name+'.ttf'));
const dig=bytes=>createHash('sha256').update(bytes).digest('hex');
const draft=JSON.parse(fs.readFileSync(path.join(out,'input.json')));
const file=(name)=>path.join(out,name);
const report={candidate:dig(candidate),localProbes:'denied by test harness',engine:'',errors:[],otherRequests:[],runs:{}};
const examples=process.argv.includes('--examples');
const counter=process.argv.includes('--counterexample');
const save=()=>fs.writeFileSync(file(counter?'counterexample.json':examples?'examples.json':'browser.json'),JSON.stringify(report,null,2)+'\n');
const exe=fs.realpathSync(process.env.HEADLESS_EXECUTABLE||'');
assert.match(path.basename(exe),/^(chrome-headless-shell|headless_shell)(\.exe)?$/i);
let browser;
const fonts=['LetterFang','Song'].map(x=>path.join(root,'fonts',x+'.ttf'));

// POSITIVE CONTROL ONLY. A separate, ephemeral template really requires the
// OFL pair, not proprietary names. Never promote this HTML, persist it or
// modify production hashes. Production must reject these as original files.
function control(){
 const rows=JSON.parse(fs.readFileSync(path.join(root,'src/faces.json')));
 let html=candidate;
 for(const [id,name,bits] of [['fang','LetterFang',8],['sunTtf','Song',0]]){
  const r=rows.find(x=>x.id===id),bytes=raw(name);
  const token=JSON.stringify(r);
  assert.ok(html.includes(token));
  const testRow={...r,sha:dig(bytes),bits,bytes:bytes.length,source:name+'.ttf'};
  html=html.replaceAll(token,JSON.stringify(testRow));
 }
 return html.replaceAll('仿宋_GB2312','Letter Fang').replaceAll('宋体','Letter Song');
}
async function isolated(label,html){
 const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block',permissions:[],
  offline:true,locale:'zh-CN',viewport:{width:1380,height:950}});
 const url='https://'+label+'.invalid/editor/';
 const result=report.runs[label]={html:dig(html),downloads:[],dialogs:[]};
 await context.route('**/*',route=>{
  const req=route.request();
  if(req.url()===url&&req.method()==='GET'&&req.isNavigationRequest())return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
  report.otherRequests.push({method:req.method(),type:req.resourceType()});return route.abort();
 });
 await context.addInitScript(()=>{
  const Original=FontFace;
  window.FontFace=class extends Original{
   constructor(name,source,options){
    if(typeof source==='string'&&/local\(/i.test(source))throw new DOMException('simulated inaccessible local name','NotAllowedError');
    super(name,source,options);
   }
  };
 });
 const page=await context.newPage();
 page.setDefaultTimeout(9000);
 page.on('pageerror',err=>{report.errors.push(err.message);console.error(err.message)});
 page.on('dialog',async d=>{
  result.dialogs.push(d.message().slice(0,120));
  if(d.type()==='confirm'&&/使用内置备用|替换|确认打开|是否打开|重新打开|当前草稿|是否继续|继续导出|载入|打开草稿/.test(d.message()))return d.accept();
  await d.dismiss();
 });
 page.on('download',d=>result.downloads.push(d.suggestedFilename()));
 await page.goto(url);
 await page.evaluate(()=>document.fonts.ready.then(()=>true));
 const fill=async(sel,files)=>{
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator(sel).click()]);
  await picker.setFiles(files);
 };
 const load=async name=>{
  await fill('#open',file(name));
  await page.waitForFunction(s=>document.querySelector('#subject').value===s&&
    document.querySelectorAll('#sheets .picblock img').length===4,draft.subject);
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
 };
 const open=async()=>{
  if(!await page.locator('#proofBody').isVisible())await page.locator('#proofToggle').click();
  await page.waitForFunction(()=>document.querySelectorAll('#proofRoles [data-role]').length===2);
 };
 const read=()=>page.evaluate(()=>({
  badge:document.querySelector('#proofBadge').innerText,state:document.querySelector('#proofPanel').dataset.state,
  message:document.querySelector('#proofStatus').textContent,roles:document.querySelector('#proofRoles').textContent,
  flash:document.querySelector('#flash').textContent,notice:document.querySelector('#fontReminder').textContent,
  status:document.querySelector('#bodyFont').textContent,mini:document.querySelector('#proofMini').textContent
 }));
 const geometry=()=>page.evaluate(()=>{
  const panel=document.getElementById('proofPanel'),r=panel.getBoundingClientRect();
  return {width:innerWidth,panelWidth:Math.round(r.width),panelOverflow:panel.scrollWidth-panel.clientWidth,
   clipped:[...panel.querySelectorAll('button:not([hidden])')].filter(n=>n.scrollWidth-n.clientWidth>1||n.scrollHeight-n.clientHeight>1).map(n=>n.id)};
 });
 const download=async(sel,name)=>{
  const [d]=await Promise.all([page.waitForEvent('download',{timeout:18000}),page.locator(sel).click()]);
  await d.saveAs(file(name));assert.equal(await d.failure(),null);
 };
 const style=async()=>{
  const cdp=await context.newCDPSession(page);
  await cdp.send('DOM.enable');await cdp.send('CSS.enable');
  const doc=await cdp.send('DOM.getDocument'),map={};
  for(const css of ['.lettername','.subject','.greeting','.para[data-offset]','.caption','.sigline']){
   const list=await cdp.send('DOM.querySelectorAll',{nodeId:doc.root.nodeId,selector:'#sheets '+css});
   const stats=new Map();
   for(const nodeId of list.nodeIds){
    const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
    for(const font of fonts){
     const name=font.postScriptName||font.familyName;
     if(!stats.has(name))stats.set(name,{...font,glyphCount:0});
     stats.get(name).glyphCount+=font.glyphCount;
    }
   }
   map[css]=Array.from(stats.values());
  }
  await cdp.detach();
  return map;
 };
 const pages=async()=>{
  const items=await page.evaluate(()=>[...document.querySelectorAll('#sheets .paper')].map(el=>({
   text:el.textContent,photos:el.querySelectorAll('.picblock img').length,
   captions:[...el.querySelectorAll('.caption')].map(n=>n.textContent),
   signature:!!el.querySelector('.sign'),overflow:el.scrollHeight-el.clientHeight
  })));
  return items.map(({text,...v})=>({...v,textSha256:dig(text)}));
 };
 return {context,result,page,fill,load,open,read,download,style,pages,geometry};
}

async function example(n){
 const session=await isolated('case'+n,candidate);
 const {context,page,fill,read,open,result,style,download,pages}=session;
 try{
  const input=file('example-'+n+'.json'),form=JSON.parse(fs.readFileSync(input));
  result.inputSha=dig(fs.readFileSync(input));
  assert.equal(result.inputSha,n===1?'32e5b262fd5b5655269a23c3564b4a11f0e4bd161eb57596788f00684fc1c227':
   '6240e8cda171f6df96a5400847fd00c47c810d821e02eeb6a8a59626eb370a45');
  await fill('#open',input);
  await page.waitForFunction(s=>document.querySelector('#body').value===s,form.body);
  await page.waitForFunction(()=>document.querySelectorAll('#proofRoles [data-role]').length===2);
  result.collapsed=await read();
  result.title=await page.locator('#songInfo').textContent();
  await page.locator('#fontToggle').click();
  await page.waitForFunction(()=>document.querySelector('#fontStatus').textContent.length>5);
  result.menu=await page.locator('#fontStatus').innerText();
  result.selected=await page.evaluate(()=>['fontTitle','fontBody'].map(id=>document.getElementById(id).value));
  await page.locator('#fontDismiss').click();
  await open();result.platform=await style();result.pages=await pages();
  result.opened=await read();save();
  result.geometry=await session.geometry();
  assert.ok(result.geometry.panelWidth>200&&result.geometry.panelOverflow<=1&&!result.geometry.clipped.length);
  if(n===1){
   assert.deepEqual(result.selected,['sunTtf','sunTtf']);
   assert.match(result.title,/备用 Letter Song/);
   assert.match(result.collapsed.status,/备用 Letter Song/);
   assert.match(result.menu,/字库未确认/);
   for(const key of ['.lettername','.subject','.para[data-offset]']){
    assert.deepEqual(result.platform[key].map(v=>v.postScriptName),['LetterSong-Regular']);
   }
  }else{
   assert.match(result.collapsed.badge,/U\+20BB7/);
   assert.match(result.collapsed.status,/缺字 U\+20BB7/);
   assert.match(result.opened.roles,/字形未覆盖 U\+20BB7/);
   assert.match(result.opened.roles,/（𠮷）/u);
  }
  await page.locator('#proofStrict').check();await page.locator('#proofRights').check();
  await page.locator('#export').click();
  await page.waitForFunction(()=>!document.querySelector('#export').disabled);
  result.blocked=await read();assert.equal(result.downloads.length,0);
  assert.match(result.blocked.badge,/精确导出已停止/);
  await page.locator('#proofStrict').uncheck();
  await download('#export','example-'+n+'.docx');
  result.full=await read();
  assert.notEqual(result.full.state,'ok');
  if(n===1)assert.equal(result.full.roles.match(/已嵌备用 Letter Song/g)?.length,2);
  else assert.match(result.full.roles,/缺少 1 个字形/);
  console.log('case',n,result.title,result.collapsed.status,result.blocked.badge,result.full.badge);
 }catch(e){console.error(await read(),result.dialogs);throw e}
 finally{await context.close()}
}
async function main(){
 browser=await chromium.launch({headless:true,executablePath:exe,args:['--disable-background-networking','--disable-sync','--disable-breakpad']});
 report.engine='Chromium '+browser.version();
 if(counter){
  await require('./counterexample.cjs')({isolated,candidate,report,dig,file,control,fonts});
  assert.deepEqual(report.otherRequests,[]);assert.deepEqual(report.errors,[]);report.passed=true;return;
 }
 if(examples){
  await example(1);await example(2);
  assert.deepEqual(report.otherRequests,[]);assert.deepEqual(report.errors,[]);report.passed=true;return;
 }
 const prod=await isolated('public-candidate',candidate);
 const {page,result,load,open,read,fill,download,style,pages}=prod;
 try{
  await load('input.json');
  await open();result.initial=await read();result.platform=await style();result.pages=await pages();save();
  assert.match(result.initial.notice,/网页无法确认/);
  assert.match(result.initial.status,/备用 Letter Fang/);
  assert.equal(result.initial.state,'warn');
  assert.deepEqual(result.pages.flatMap(p=>p.captions),draft.blocks.map(b=>b.caption));
  assert.ok(result.pages.length>1&&result.pages.at(-1).signature&&result.pages.every(item=>item.overflow<=1));
  for(const [role,counts] of Object.entries(result.platform)){
   if(role==='.sigline'&&!counts.length)continue;
   assert.equal(counts.length,1);
   assert.ok(counts[0].isCustomFont&&counts[0].glyphCount>0);
   assert.equal(counts[0].postScriptName,['.subject','.lettername'].includes(role)?'LetterSong-Regular':'LetterFang-Regular');
  }
  await fill('#proofPick',fonts);
  await page.waitForFunction(()=>document.querySelector('#proofImport').innerText.includes('跳过 2'));
  await open();
  result.rejected=await page.locator('#proofImport').innerText();
  await page.locator('#proofStrict').check();
  await page.locator('#proofRights').check();
  await page.locator('#export').click();
  await page.waitForFunction(()=>!document.querySelector('#export').disabled);
  result.blocked=await read();save();console.log('blocked',result.blocked.badge,result.blocked.flash);
  assert.match(result.blocked.badge,/精确导出已停止/);
  assert.equal(result.downloads.length,0);
  await download('#proofFallback','alternative.docx');result.alt=await read();
  assert.match(result.alt.roles,/未嵌字/);
  assert.match(result.downloads[0],/字体替代版\.docx$/);
  await page.locator('#proofStrict').uncheck();
  await download('#export','open-full.docx');result.full=await read();save();
  assert.match(result.full.roles,/已嵌备用 Letter Song · 与预览同字库/);
  assert.match(result.full.roles,/已嵌备用 Letter Fang · 与预览同字库/);
  assert.equal(result.full.state,'warn');
  await download('#save','saved.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(file('saved.json'))),draft);
  await page.locator('#fontToggle').click();
  await page.locator('#fontBody').selectOption('sunTtf');
  await page.waitForFunction(()=>document.querySelector('#bodyFont').textContent.includes('备用 Letter Song'));
  await page.waitForFunction(()=>document.querySelector('#fontStatus').textContent.includes('备用')||
     document.querySelector('#fontStatus').textContent.includes('字库未确认'));
  result.menu=await page.locator('#fontStatus').innerText();
  await page.locator('#fontDismiss').click();
  await open();
  result.chosen=await read();result.chosenPlatform=await style();
  assert.match(result.chosen.mini,/正文预览 备用 Letter Song/);
  assert.match(result.chosen.roles,/正文模板仿宋_GB2312 · 稿件选择 宋体 · TTF预览内置备用 Letter Song/);
  assert.equal(result.chosenPlatform['.para[data-offset]'][0].postScriptName,'LetterSong-Regular');
  await download('#export','selected-no-source.docx');
  result.chosenOutput=await read();
  assert.equal(result.chosenOutput.state,'warn');
  assert.match(result.chosenOutput.roles,/正文.*Word宋体嵌入已嵌备用 Letter Song/);
  await page.setViewportSize({width:360,height:780});
  result.mobilePanel=await prod.geometry();
  assert.ok(result.mobilePanel.panelWidth>200&&result.mobilePanel.panelOverflow<=1&&!result.mobilePanel.clipped.length);
  console.log('public candidate',result.pages.length,'pages',result.chosen.status,result.chosenOutput.badge);
  save();
 }catch(err){
  console.error(await read().catch(()=>null),result.dialogs);throw err
 }finally{await prod.context.close()}
 const demo=await isolated('ofl-control',control());
 try{
  const {page,load,open,fill,result,read,style,pages,download}=demo;
  await load('saved.json');await open();
  result.beforeImport=await read();
  await fill('#proofPick',fonts);
  await page.waitForFunction(()=>document.querySelector('#proofImport').textContent.includes('已核对 2'));
  await open();
  result.import=await read();save();
  console.log('OFL control',result.import.badge,result.import.mini);
  assert.match(result.import.badge,/预览字库及用字已核对/);
  await page.locator('#proofStrict').check();
  await page.locator('#export').click();
  await page.waitForFunction(()=>!document.querySelector('#export').disabled);
  result.noRights=await read();assert.equal(result.downloads.length,0);
  assert.match(result.noRights.badge,/请确认嵌入授权/);
  await page.locator('#proofRights').check();
  await download('#export','control.docx');
  result.full=await read();result.platform=await style();result.pages=await pages();
  assert.equal(result.full.state,'ok');assert.deepEqual(result.pages,prod.result.pages);
  await fill('#proofReopen',file('control.docx'));
  await page.waitForFunction(()=>!document.querySelector('#proofReopen').disabled);
  result.rechecked=await read();
  assert.equal(result.rechecked.state,'ok');
  const buffer=execFileSync('python3',['-B',path.join(__dirname,'negative.py'),out],{maxBuffer:32*1024*1024});
  await fill('#proofReopen',{name:'changed.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer});
  await page.waitForFunction(()=>!document.querySelector('#proofReopen').disabled);
  result.tampered=await read();
  assert.equal(result.tampered.state,'warn');assert.match(result.tampered.roles,/Songti SC/);
  assert.match(result.tampered.roles,/嵌入数据无法核验/);
  await page.locator('#body').fill(draft.body+'\n缺字对照\u{10ffff}');
  await page.waitForFunction(()=>document.querySelector('#proofPanel').dataset.state!=='ok');
  await page.locator('#export').click();
  await page.waitForFunction(()=>!document.querySelector('#export').disabled);
  result.missing=await read();save();
  assert.equal(result.downloads.length,1);
  assert.match(result.missing.roles,/U\+10FFFF/);
  assert.equal(result.missing.state,'warn');
  // Recreate the document in the same disposable browser origin: no JS state,
  // just the user's earlier explicit import and an independently saved draft.
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#bodyFont').textContent.includes('已导入')||
    document.querySelector('#songInfo').textContent.includes('已导入'));
  await load('saved.json');
  await page.waitForFunction(d=>document.querySelector('#body').value===d,draft.body);
  await open();result.reloaded=await read();result.reloadedPages=await pages();
  assert.match(result.reloaded.badge,/预览字库及用字已核对/);
  assert.deepEqual(result.reloadedPages,result.pages);
  assert.equal(await page.locator('#proofRights').isChecked(),false);
  assert.equal(await page.locator('#proofStrict').isChecked(),false);
  result.reloadedPlatform=await style();
  assert.deepEqual(result.reloadedPlatform,result.platform);
  console.log('assertions',result.noRights.badge,result.full.badge,result.rechecked.badge,result.missing.badge);
 }catch(err){
  console.error(await demo.read().catch(()=>null),demo.result.dialogs);throw err
 }finally{await demo.context.close()}
 assert.deepEqual(report.otherRequests,[]);assert.deepEqual(report.errors,[]);
 report.passed=true;
}
main().catch(e=>{console.error(e.message);process.exitCode=1}).finally(async()=>{save();await browser?.close()});
