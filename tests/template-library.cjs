'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {render}=require('../src/engine.cjs'),preset=require('../src/template-preset.js');

(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'template-library-'));
 const file=name=>path.join(dir,name);
 let browser,p;
 const errors=[],prompts=[];
 let cancel=false;
 const shot=async name=>{
  if(p&&process.env.NOTICE_PROOF)await p.screenshot({path:path.join(process.env.NOTICE_PROOF,'template-library-'+name+'.png')});
 };
 try{
  await render({to:'模拟收件方',subject:'模拟现场核对',body:'现场区域：样例位置\n复查区域：样例位置',embed:false,date:'2026-01-01'},dir,{portable:true});
  await fs.writeFile(file('map.json'),JSON.stringify([{name:'区域名称',find:'样例位置',all:true}]));
  execFileSync(process.platform==='win32'?'python':'python3',['-I','-S','skills/work-contact-letter/scripts/word_template.py',
   'make',file('letter.docx'),'--map',file('map.json'),'--out',file('复查记录.dotx')]);
  const word={name:'复查记录.dotx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.template',buffer:await fs.readFile(file('复查记录.dotx'))};
  // Simulate a transferred preset that still contains another day's counts.
  function report(name,trade){
   const d=preset.fresh('户内整改日报');
   Object.assign(d.daily,{project:'模拟园区',total:'23',closed:'7',workRates:[{company:'甲单位',trade,total:'23',closed:'7'}]});
   return {name:name+'.模板.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
    format:preset.format,name,options:{organization:true,rows:true,wording:false},draft:d}))};
  }
  const daily=report('工程进度','门窗');
  const checkDaily=q=>{
   assert.equal(q.project,'模拟园区');
   assert.equal(q.total,'');assert.equal(q.closed,'');assert.equal(q.rate,'');
   assert.deepEqual(q.workRates,[{company:'甲单位',trade:'门窗',total:'',closed:''}]);
  };
  browser=await chromium.launch({headless:true,channel:process.argv[3]||'chrome'});
  p=await browser.newPage({offline:true,acceptDownloads:true,colorScheme:'light',viewport:{width:1330,height:938}});
  p.setDefaultTimeout(10000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.on('dialog',d=>{prompts.push(d.message());return cancel?d.dismiss():d.accept()});
  const click=name=>p.getByRole('button',{name,exact:true}).click();
  const rows=()=>p.locator('#libraryRows .libraryRow strong').allTextContents();
  const library=async()=>{
   await p.click('#wordLibrary');
   await p.waitForSelector('#templateLibrary[open] #libraryImport:enabled');
  };
  async function batch(files,expected,dismiss=false){
   const previous=await p.textContent('#libraryStatus');
   prompts.length=0;cancel=dismiss;
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.click('#libraryImport')]);
   assert(chooser.isMultiple());
   await chooser.setFiles(files);
   await p.waitForFunction(last=>!$('libraryImport').disabled&&$('libraryStatus').textContent!==last,previous);
   cancel=false;
   assert.match(await p.textContent('#libraryStatus'),expected);
  }
  await p.goto(pathToFileURL(path.resolve(process.argv[2])).href+'#editor');
  await p.fill('#subject','编辑中的函件');await p.fill('#body','导入模板时保留这段正文。');
  const before=await p.evaluate(()=>getDraft());
  await library();
  await batch([word,{...daily,buffer:Buffer.from('{')}],/本批未存入.*工程进度/);
  assert.deepEqual(prompts,[]);assert.deepEqual(await rows(),[]);
  await batch([word,report('复查记录','门窗')],/本批未存入.*两份.*复查记录/);
  assert.deepEqual(prompts,[]);assert.deepEqual(await rows(),[]);
  await batch([word,daily],/已取消/,true);
  assert.equal(prompts.length,1);assert.deepEqual(await rows(),[]);
  await batch([word,daily],/已存入 2 份/);
  assert.match(prompts[0],/Word 原稿 1 份.*内置文种模板 1 份/);
  assert.deepEqual((await rows()).sort(),['工程进度','复查记录'].sort());
  await shot('batch');
  await batch([report('工程进度','不应覆盖')],/未覆盖/);
  assert.deepEqual(prompts,[]);
  await batch([word,report('每周跟进','消防')],/已存入 1 份.*跳过.*1 份/);
  assert.deepEqual(await p.evaluate(()=>getDraft()),before);
  await p.reload();await library();
  assert.deepEqual((await rows()).sort(),['工程进度','复查记录','每周跟进'].sort());
  await p.fill('#libraryFind','户内整改');
  assert.deepEqual((await rows()).sort(),['工程进度','每周跟进'].sort());
  await p.fill('#libraryFind','工程进度');
  assert.deepEqual(await rows(),['工程进度']);
  // Check the stored bytes as well as the new draft. Opening alone would
  // hide an import that accidentally retained old figures in the library.
  const [download]=await Promise.all([p.waitForEvent('download'),click('导出 工程进度')]);
  assert.equal(download.suggestedFilename(),'工程进度.模板.json');
  checkDaily(JSON.parse(await fs.readFile(await download.path(),'utf8')).draft.daily);
  // The previous release could store a signature when "keep organization"
  // was selected. Simulate the old on-disk record, then export without opening.
  const stale=preset.create(preset.fresh('施工材料样本确认表'),'旧版留存',{organization:true});
  Object.assign(stale.draft.sheet,{project:'保留项目',center:'上次签字',engineer:'先前经办人'});
  await p.evaluate(old=>new Promise((ok,fail)=>{
   const req=indexedDB.open('bfwy.wordTemplates',1);
   req.onerror=()=>fail(req.error);
   req.onsuccess=()=>{
    const db=req.result,tx=db.transaction(['index','files'],'readwrite');
    tx.objectStore('index').add({name:old.name,keys:[old.draft.kind],mode:'preset',time:1});
    tx.objectStore('files').add(new TextEncoder().encode(JSON.stringify(old)).buffer,old.name);
    tx.oncomplete=()=>{db.close();ok()};tx.onabort=()=>{db.close();fail(tx.error)};
   };
  }),stale);
  await library();
  const [fromLegacy]=await Promise.all([p.waitForEvent('download'),click('导出 旧版留存')]);
  const clean=JSON.parse(await fs.readFile(await fromLegacy.path(),'utf8'));
  assert.equal(clean.draft.sheet.project,'保留项目');
  assert.doesNotMatch(JSON.stringify(clean),/上次签字|先前经办人/);
  await library();
  const [fromOriginal]=await Promise.all([p.waitForEvent('download'),click('导出 复查记录')]);
  assert((await fs.readFile(await fromOriginal.path())).equals(word.buffer));
  await library();await click('填写 工程进度');
  await p.waitForFunction(()=>projectUI.kind==='户内整改日报');
  checkDaily(await p.evaluate(()=>projectUI.get().daily));
  await library();await p.fill('#libraryFind','区域名称');
  assert.deepEqual(await rows(),['复查记录']);
  await click('填写 复查记录');
  await p.getByLabel('区域名称',{exact:true}).fill('甲区一层');
  assert.equal((await p.innerText('#wordPaper')).split('甲区一层').length-1,2);
  assert.deepEqual(errors,[]);
  console.log('Mixed template import: cancel, rollback, duplicate protection, unchanged draft, clean transfer, search and linked filling passed.');
 }catch(e){
  if(p&&!p.isClosed()){
   console.error(errors,await p.evaluate(()=>['libraryStatus','libraryNote','flash'].map(id=>document.getElementById(id)?.textContent)).catch(()=>[]));
   await shot('failure').catch(()=>{});
  }
  throw e;
 }finally{
  if(browser)await browser.close();
  await fs.rm(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1});
