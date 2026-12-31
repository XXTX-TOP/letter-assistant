// Real file picker, downloaded spreadsheet, explicitly submitted row and independent Word readback.
// The local form takes one named synthetic sample. The catalogue sweep stays on hosted Linux.
'use strict';
const {chromium}=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const single=process.argv[2]==='--single';
if(!single)require('../hosted-only.cjs');
const root=single?process.argv[3]:fs.mkdtempSync(path.join(os.tmpdir(),'region-output-'));
const first='region/business-locales/v1/函';
const here=pathToFileURL(path.resolve('dist/LetterAssistant.html')).href;
const filename=n=>String(n+1).padStart(5,'0');
(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROMIUM_FOR_TEST,
  args:['--disable-background-networking','--disable-sync','--no-first-run']});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1410,height:910}});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('network')});
  page.setDefaultTimeout(9000);
  const click=s=>page.locator(s).first().click();
  const idle=()=>page.waitForFunction(()=>document.querySelector('#batchDialog')?.getAttribute('aria-busy')==='false'||
    document.querySelector('#batchDialog[open]:not([aria-busy])'));
  const message=()=>page.locator('#bxNotice').innerText();
  const download=async(selector,file)=>{
   const [d]=await Promise.all([page.waitForEvent('download'),click(selector)]);
   await d.saveAs(file);await idle();
  };
  await page.goto(here);
  await page.waitForSelector('.la-center[aria-busy="false"]');
  await click('[data-lc-action=batch]');
  await page.waitForSelector('#batchDialog[open]');
  assert.equal(await page.locator('#laRegionalDialog').count(),0);
  await page.selectOption('#bxKind','regional');
  const rows=await page.evaluate(()=>letterRegional.batchTemplates().map(t=>({
   id:t.id,title:t.title,fields:t.fields.length,numbered:t.numbered,blocked:t.blocked
  })));
  assert.equal(new Set(rows.map(t=>t.id)).size,20);
  assert.deepEqual(rows.filter(t=>t.blocked||t.fields<3),[]);
  assert.equal(await page.locator('#bxKind option[value^="region/"]').count(),20);
  assert.equal(await page.locator('#bxKind option[value^="catalog/"]').count(),148);
  assert.deepEqual(rows.filter(t=>t.numbered).map(t=>t.id).sort(),['region/carta','region/oficio','region/tw-letter']);
  const successes=[],held=[];
  const prompts=[];
  page.on('dialog',d=>{
   if(d.type()==='confirm'&&d.message()==='切换模板后要重新选择数据文件。继续吗？'){
    prompts.push(true);return d.accept();
   }
   prompts.push(false);return d.dismiss();
  });
  const all=single?rows.filter(t=>t.id===(process.argv[4]||first)):rows;
  assert.equal(all.length,single?1:20);
  for(const [i,t] of all.entries())try{
   const record=filename(i),project=path.join(root,record);
   fs.mkdirSync(project);
   const file=name=>path.join(project,name);
   const py=action=>execFileSync('python3',['-IBS','tests/batch/region-package.py',action,project,record],{stdio:'inherit'});
   await page.selectOption('#bxKind',t.id);
   assert.equal(await page.inputValue('#bxKind'),t.id);
   assert.ok(prompts.every(Boolean),'unexpected confirmation');
   assert.ok(!await page.isVisible('#bxAuto'));
   await download('#bxDownload',file('blank.xlsx'));
   py('populate');
   let currentBook='input.xlsx';
   const plan=async()=>{
    await page.setInputFiles('#bxBook',file(currentBook));await idle();
    assert.ok(await page.isEnabled('#bxPlan'),t.id+' '+await message());
    await click('#bxPlan');await idle();
    return message();
   };
   // The Ofício and Carta examples deliberately contain the same EX/007/26.
   // Exercise the original collision, then provide a separately approved fictional number.
   if(t.id==='region/carta'&&successes.includes('region/oficio')){
    assert.ok((await plan()).includes('待核对 1'));
    assert.match(await page.locator('#bxScroll').innerText(),/文号已被其他记录占用/u);
    assert.equal(await page.isEnabled('#bxRun'),false);
    assert.ok(!await page.evaluate(([id,r])=>letterBatchLedger.latest(id,r),[t.id,record]));
    assert.equal(await page.locator('#bxDeliver button:has-text("ZIP")').count(),0);
    console.log('BLOCKED duplicate published reference without reserving a new number or version');
    py('separate-carta');
    currentBook='independent.xlsx';
   }
   const state=await plan(),detail=await page.locator('#bxScroll').innerText();
   assert.ok(state.includes('新增 1'),t.id+' '+state+' '+detail.slice(-350));
   assert.ok(detail.includes(record));
   assert.equal(await page.isEnabled('#bxRun'),false);
   await click('#bxConfirm');await click('#bxRun');await idle();
   const status=await message();
   if(!status.includes('本次保存 1 份，失败 0 份')){
    const issues=await page.locator('#bxScroll').innerText();
    assert.match(issues,/请在地区编辑器核实缺少的字体或字形/u,t.id+' '+issues.slice(-360));
    const current=await page.evaluate(([id,r])=>letterBatchLedger.latest(id,r),[t.id,record]);
    assert.ok(!current);assert.equal(await page.locator('#bxDeliver button:has-text("ZIP")').count(),0);
    held.push(t.id);console.log('FONT HOLD',t.id,issues.split('字形：').pop().slice(0,120));
    continue;
   }
   await download('#bxDeliver button:has-text("ZIP")',file('output.zip'));
   py('verify');successes.push(t.id);
   assert.match(await plan(),/无变化 1/);
   assert.equal(await page.isEnabled('#bxRun'),false);
   console.log('READBACK',t.id,t.fields,t.numbered?'manual dispatch':'independent ID');
   if(single)await page.screenshot({path:file('unchanged.png')});
  }catch(err){
   if(single)throw err;
   errors.push(t.id+' '+err.message);console.error('FAILED',t.id,err.stack);
  }
  console.log('REGIONAL',JSON.stringify({outputs:successes.length,fontHold:held}));
  assert.deepEqual(errors,[]);
  assert.equal(successes.length+held.length,all.length);
  assert.ok(successes.length>0,'No Word document could be independently verified');
  if(!single){
   // Missing typefaces must not turn all of the first-party templates into passes.
   assert.ok(successes.includes(first)&&successes.includes('region/business-locales/v1/通知'),'General template check incomplete');
   if(held.length)console.warn('::warning::Templates pending native fonts. No files or claims committed for '+held.join(', '));
  }
  if(successes.includes(first)){
   await click('#bxClose');
   const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click('[data-lc-action=pick]')]);
   const original=path.join(root,filename(all.findIndex(t=>t.id===first)),'copy.region.json');
   await chooser.setFiles(original);
   await page.waitForSelector('dialog#laRegionalDialog[open]');
   const mounted=await page.evaluate(()=>{
    const root=document.querySelector('#laRegionalDialog > div').shadowRoot;
    return Object.fromEntries(Array.from(root.querySelectorAll('#laR-fields [name]'),f=>[f.name,f.value]));
   });
   const draft=JSON.parse(fs.readFileSync(original,'utf8'));
   for(const key of ['first','second']){
    for(const field of ['body','title','sender'])assert.equal(mounted[key+'.'+field],draft[key][field]);
   }
   if(single)await page.screenshot({path:path.join(root,'reopen.png')});
   console.log('Reopened both sections in the actual regional editor via Home');
  }
  assert.deepEqual(errors,[]);
 }finally{
  await browser.close();
  if(!single)fs.rmSync(root,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exitCode=1});
