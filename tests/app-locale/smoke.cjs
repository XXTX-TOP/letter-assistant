'use strict';
// One synthetic offline editing session. Pass the built LetterAssistant.html
// to exercise the real application, or omit it to check just the packaged shell.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const {phase,navigate}=require('./timing.cjs');

async function run(page,file,shell){
 const errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/iu.test(r.url()))external.push(new URL(r.url()).protocol)});
 page.setDefaultTimeout(3500);
 await navigate(page,pathToFileURL(file).href+(shell?'':'#editor'),shell?'shell':'editor');
 assert.deepEqual(errors,[]);
 const state=()=>page.evaluate(()=>letterAppLocale.get());
 const initial={ui:'zh-Hans-CN',document:'zh-Hans-CN',region:'CN',paper:'A4'};
 assert.deepEqual(await state(),initial);
 assert.equal(await page.locator('#laLocaleChoices select').count(),0);
 const el=name=>page.locator('#'+name);
 const choice=(key,value)=>page.locator('[data-la-choice="'+key+'"]').selectOption(value);
 const snapshot=()=>page.evaluate(()=>{
  const body=document.getElementById('body');
  return {value:body.value,subject:document.getElementById('subject').value,
   selection:[body.selectionStart,body.selectionEnd,body.selectionDirection],
   number:document.getElementById('seq').value,priority:document.querySelector('[name=level]:checked').value,
   focused:document.activeElement===body};
 });
 const sample='（测试）通知　函件主题\nAssunto de teste 💡';
 await el('subject').fill('通知');
 await el('seq').fill('003');
 await el('body').fill(sample);
 await el('body').press('End');
 await page.keyboard.insertText('X');
 await el('body').evaluate(n=>n.setSelectionRange(2,8,'backward'));
 await page.evaluate(()=>{
  window.testEvents=[];
  document.addEventListener('la-locale-change',e=>window.testEvents.push(e.detail));
 });
 const before=await snapshot();
 const switched=await page.evaluate(()=>{
  const a=letterAppLocale;
  return [a.setUI('en-US'),a.setUI('xx-XX'),a.text('no.resource','退回'),a.text('no.resource'),
   a.templateName('工作联系函'),a.templateName('unregistered/internal'),
   a.keywords('通知','标准公文').includes('Notice'),
   a.text('regional.closeWarning','').startsWith('The regional')];
 });
 assert.deepEqual(switched,[true,false,'退回','','Business letter','',true,true]);
 assert.equal(await page.locator('#laLocaleChoices select').count(),4);
 assert.deepEqual(await snapshot(),before);
 assert.deepEqual(await state(),{...initial,ui:'en-US'});
 assert.equal((await el('save').textContent()).trim(),'Save draft');
 assert.equal((await page.locator('#draftHeading>h2').textContent()).trim(),'Business letter');
 const pin=page.locator('#quickTypes [data-la-original="工作联系函"]');
 assert.equal((await pin.textContent()).trim(),'Business letter');
 assert.equal(await pin.getAttribute('data-template-kind'),'工作联系函');
 assert.equal(await pin.locator('svg').count(),1);
 assert.equal(await el('subject').getAttribute('placeholder'),await page.evaluate(()=>letterLocale.text('en-US','header.subjectSample')));
 if(shell){
  assert.equal(await el('sheets').textContent(),'通知 · 函件主题');
  assert.equal(await el('quickClose').textContent(),'通知');
  assert.equal(await el('nativeBodyOpen').textContent(),'Separate editor');
  assert.equal(await page.locator('#quickTypes h3').textContent(),'Notices and reminders');
  await page.locator('#quickTypes [data-la-original="突发事件"]').evaluate(n=>n.click());
  assert.equal(await page.evaluate(()=>kind),'突发事件处理记录表');
 }
 await el('laLocaleButton').click();
 await choice('ui','pt-MO');
 await choice('document','zh-Hant-TW');
 await choice('region','US');
 assert.deepEqual(await state(),{ui:'pt-MO',document:'zh-Hant-TW',region:'US',paper:'Letter'});
 await choice('paper','A4');
 const saved={ui:'pt-MO',document:'zh-Hant-TW',region:'US',paper:'A4'};
 assert.deepEqual(await state(),saved);
 assert.equal(await el('laLocaleTitle').textContent(),'Idioma e região');
 assert.equal((await el('save').textContent()).trim(),'Guardar');
 assert.equal(await el('save').getAttribute('aria-label'),'Guardar rascunho');
 if(!shell){
  for(const [id,label] of [['fontToggle','Tipo de letra'],['formatRed','Texto a vermelho']]){
   assert.equal(await el(id).getAttribute('aria-label'),label);
   assert.equal((await el(id).textContent()).trim(),label);
  }
 }
 if(shell){
  await el('export').evaluate(n=>{n.textContent='Export Word'});
  assert.equal((await el('export').textContent()).trim(),'Exportar Word');
  await page.setViewportSize({width:360,height:760});
  assert.equal(await el('laLocaleDialog').evaluate(n=>n.scrollWidth<=n.clientWidth&&n.getBoundingClientRect().width<=window.innerWidth),true);
  await page.setViewportSize({width:1360,height:940});
 }
 assert.equal(await page.locator('[data-la-choice=ui] option').count(),9);
 assert.equal(await page.locator('[data-la-choice=region] option').count(),7);
 assert.deepEqual(await page.evaluate(()=>window.testEvents.at(-1)),saved);
 assert.equal(await page.evaluate(()=>window.testEvents.length),5);
 await page.keyboard.press('Escape');
 await el('laLocaleDialog').waitFor({state:'hidden'});
 assert.deepEqual(await snapshot(),before);
 await page.keyboard.press('ControlOrMeta+z');
 assert.equal((await snapshot()).value,sample);
 await page.reload();
 assert.deepEqual(await state(),saved);
 const safe=await page.evaluate(()=>{
  const s=JSON.parse(localStorage.getItem('letter.assistant.languages.v1'));
  return Object.keys(s).sort();
 });
 assert.deepEqual(safe,['document','paper','region','ui']);
 await page.evaluate(()=>letterAppLocale.setUI('en-GB'));
 await el('chooseType').evaluate(n=>n.click());
 const result=page.locator('#typeList [data-la-original="通知"]');
 if(shell)await result.evaluate(n=>n.click());
 else{
  await el('typeFilter').fill('Notice');
  assert.ok(await result.count()>0);
 }
 if(shell){
  assert.equal(await page.evaluate(()=>kind),'通知');
  assert.equal(await el('docName').textContent(),'Notice');
  assert.equal(await page.locator('#chooseType span').textContent(),'All templates');
 }
 await page.evaluate(()=>letterAppLocale.setUI('zh-CN'));
 assert.equal((await pin.textContent()).trim(),'工作联系函');
 assert.equal((await el('save').textContent()).trim(),'保存草稿');
 if(!shell){
  // Reopen the same diagnostic panel in another language. The filter and
  // log retain their internal values and local AI stays explicitly opt-in.
  const before=await page.inputValue('#body');
  const cases=[['en-US','Statistics and retention','Completion'],['pt-MO','Estatísticas e retenção','Sugestões'],
   ['zh-CN','统计与留存','补全']];
  for(const [ui,daily,scope] of cases){
   await page.evaluate(tag=>letterAppLocale.setUI(tag),ui);
   await el('logButton').click();
   assert.equal(await page.locator('[data-logtab=daily]').innerText(),daily);
   assert.equal(await el('logCenter').getAttribute('lang'),(await state()).ui);
   if(ui==='en-US'){
    await el('logMode').selectOption('1');
    await el('logScope').selectOption('补全');
   }
   assert.equal(await el('logScope').inputValue(),'补全');
   assert.equal(await page.locator('#logScope option:checked').textContent(),scope);
   assert.equal(await el('logAIEnable').isChecked(),false);
   assert.deepEqual(await page.evaluate(()=>[letterLog.mode,letterLog.scope]),[1,'补全']);
   if(ui==='zh-CN')await el('logMode').selectOption('0');
   await el('logClose').click();await el('logCenter').waitFor({state:'hidden'});
  }
  assert.equal(await page.inputValue('#body'),before);
 }
 if(shell){
  await page.evaluate(()=>{
   Object.defineProperty(window,'localStorage',{get(){throw new Error('disabled')}});
   letterAppLocale.setUI('zh-HK');
  });
  assert.equal((await state()).ui,'zh-Hant-HK');
  assert.equal(await el('laLocaleProblem').evaluate(n=>!n.hidden&&!!n.textContent),true);
 }
 assert.deepEqual(errors,[]);
 assert.deepEqual(external,[]);
 console.log('Offline language, stable IDs, menu selection, focus/undo and preference smoke passed ('+
  (shell?'synthetic shell':'built editor')+').');
}
async function main(){
 const shell=!process.argv[2],dir=shell?fs.mkdtempSync(path.join(os.tmpdir(),'language-check-')):null;
 const file=shell?path.join(dir,'editor.html'):path.resolve(process.argv[2]);
 let browser;
 try{
  if(shell)fs.writeFileSync(file,execFileSync('python3',['-IB',path.join(__dirname,'fixture.py')],{maxBuffer:2**20}));
  else require('./tables.cjs')(file);
  browser=await phase('launch',()=>chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.LA_CHROME||undefined,
   args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run']}));
  const page=await phase('new-page',()=>browser.newPage({locale:'en-US',offline:true,acceptDownloads:false,viewport:{width:1360,height:940}}));
  await run(page,file,shell);
  if(!shell)await require('./draft-recovery.cjs')(browser,pathToFileURL(file).href);
 }finally{
  await browser?.close();
  if(shell)fs.rmSync(dir,{recursive:true,force:true});
 }
}
main().catch(error=>{console.error(error);process.exitCode=1});
