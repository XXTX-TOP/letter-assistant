'use strict';
// One fictional letter, one offline headless page. Never opens a desktop browser or print dialog.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const docs=require('../../src/locale/document.js'),l=require('../../src/locale/index.js');
if(!process.argv[2])throw new Error('Pass the scratch directory containing editor.html built with --example');
const dir=path.resolve(process.argv[2]),file=n=>path.join(dir,n);
const fixture=docs.create({document:'zh-MO',secondary:'pt-MO',region:'MO',pageBreak:true,number:'EX–A7',date:'2026-12-28'},true);
const input=(name,obj)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))});
async function verify(){
 const launch={headless:true,args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run']};
 if(process.env.LA_CHROME)launch.executablePath=process.env.LA_CHROME;
 const browser=await chromium.launch(launch);
 try{
  const page=await browser.newPage({viewport:{width:1360,height:940},acceptDownloads:true,offline:true,locale:'zh-CN'});
  const errors=[],network=[],files=[];
  page.setDefaultTimeout(4000);
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.on('request',r=>{if(!/^(file|data|blob):/u.test(r.url()))network.push(new URL(r.url()).protocol)});
  page.on('download',d=>files.push(d.suggestedFilename()));
  page.on('dialog',d=>d.dismiss());
  await page.goto(pathToFileURL(file('editor.html')).href);
  const by=id=>page.locator('#'+id);
  const select=k=>page.locator('[data-la-choice="'+k+'"]');
  const settled=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
  const screen=()=>page.evaluate(()=>Array.from(document.querySelectorAll('#paper p'),p=>p.textContent));
  const trigger=async(id,target)=>{
   const [download]=await Promise.all([page.waitForEvent('download'),by(id).click()]);
   await download.saveAs(file(target));
   assert.equal(await download.failure(),null);
  };
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('html').getAttribute('lang'),'zh-Hans-CN');
  assert.equal(await by('paper').locator('.sheet').count(),2);
  assert.equal(await select('document').inputValue(),'zh-Hant-MO');
  assert.equal(await select('region').inputValue(),'MO');
  await by('draftFile').setInputFiles(input('fixture.json',fixture));
  await page.waitForFunction(s=>document.getElementById('action').textContent===s,l.text('zh-CN','status.loaded'));
  const expected=docs.checked(fixture).sections.flatMap(s=>s.items.map(i=>i.text));
  assert.deepEqual(await screen(),expected);
  await select('ui').selectOption('en-US');
  assert.equal(await by('docx').innerText(),'Export Word');
  assert.deepEqual(await screen(),expected);
  await select('region').selectOption('US');
  assert.match(await by('stock').textContent(),/^Letter/u);
  assert.equal(await select('document').inputValue(),'zh-Hant-MO');
  await select('paper').selectOption('A4');
  assert.match(await by('stock').textContent(),/^A4/u);
  await select('document').selectOption('en-GB');
  assert.equal(await by('draft-body').inputValue(),fixture.first.body);
  assert.equal(await by('paper').locator('section').first().getAttribute('lang'),'en-GB');
  await select('document').selectOption('zh-Hant-MO');
  await select('region').selectOption('MO');
  await select('paper').selectOption('auto');
  await select('ui').selectOption('pt-MO');
  assert.equal(await by('docx').innerText(),l.text('pt-MO','menu.export'));
  await by('second').click();
  assert.equal(await by('draft-body').inputValue(),fixture.second.body);
  await by('secondary').selectOption(''); // cancelled removal
  assert.equal(await by('secondary').inputValue(),'pt-MO');
  assert.equal(await by('draft-body').inputValue(),fixture.second.body);
  await by('pageBreak').uncheck();await settled();
  assert.equal(await by('paper').locator('.sheet').count(),1);
  await by('pageBreak').check();await settled();
  assert.equal(await by('paper').locator('.sheet').count(),2);
  await by('first').click();
  await select('ui').selectOption('zh-Hans-CN');
  const stress='  <看板> & "图" 𭉝 𫬷 㗩\n\nObservação e\u0301  ';
  // Hold an in-memory file read until a later keystroke has already changed the draft.
  await page.evaluate(()=>{
   const original=File.prototype.arrayBuffer;
   File.prototype.arrayBuffer=function(){
    File.prototype.arrayBuffer=original;
    return new Promise(resolve=>{window.resumeFixture=()=>resolve(original.call(this))});
   };
  });
  await by('draftFile').setInputFiles(input('pending.json',fixture));
  await page.waitForFunction(()=>typeof window.resumeFixture==='function');
  await by('draft-body').fill(stress);await settled();
  await page.evaluate(()=>window.resumeFixture());
  await page.waitForFunction(s=>document.getElementById('action').textContent===s,l.text('zh-CN','error.changed'));
  assert.equal(await by('draft-body').inputValue(),stress);
  await select('ui').selectOption('zh-Hant-HK');
  assert.equal(await by('draft-body').inputValue(),stress);
  assert.equal((await by('paper').locator('.sheet:first-child [data-field=body]').allTextContents()).join('\n'),stress);
  await by('draftFile').setInputFiles(input('future.json',{...fixture,unknown:'future'}));
  await page.waitForFunction(s=>document.getElementById('action').textContent===s,l.text('zh-HK','error.draft'));
  assert.equal(await by('draft-body').inputValue(),stress);
  await by('draft-body').fill('أ');await settled();await by('docx').click();
  assert.ok((await by('valid').textContent()).includes(l.text('zh-HK','error.rtl')));
  assert.equal(files.length,0);
  await by('draft-body').fill(fixture.first.body);await settled();
  await select('ui').selectOption('zh-Hans-CN');
  assert.deepEqual(await screen(),expected);
  await trigger('save','example.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(file('example.json'),'utf8')),fixture);
  fs.writeFileSync(file('plan.json'),JSON.stringify(docs.checked(fixture),null,2));
  await trigger('docx','example.docx');
  assert.deepEqual(files,['letter-2026-12-28.json','letter-2026-12-28.docx']);
  assert.deepEqual(await page.evaluate(()=>({...window.localStorage})),{'letter.office.ui.v1':'zh-Hans-CN'});
  await page.reload();
  await by('draftFile').setInputFiles(file('example.json'));
  await page.waitForFunction(s=>document.getElementById('action').textContent===s,l.text('zh-CN','status.loaded'));
  assert.deepEqual(await screen(),expected);
  await page.pdf({path:file('print.pdf'),preferCSSPageSize:true,printBackground:true});
  await page.screenshot({path:file('editor.png')});
  const source=fs.readFileSync(path.resolve(__dirname,'../../src/header.html'),'utf8');
  const toolbar=source.match(/<div class="actions">[\s\S]*?<\/div>/u)[0]+source.match(/<button[^>]*id="formatBold"[^>]*>.*?<\/button>/u)[0];
  const nav=fs.readFileSync(path.resolve(__dirname,'../../src/workspace-nav.html'),'utf8');
  const check=await page.evaluate(markup=>{
   // Use markup from the real app without running the app or loading any production drafts.
   const root=document.createElement('div');
   root.innerHTML=markup+'<textarea>工作联系函</textarea><strong data-la-template="电梯保养通知"></strong><div id="mount"></div>';
   root.querySelector('#quickTypes').innerHTML='<button>工作联系函</button>';
   const old=root.querySelector('#fresh svg');
   letterLocaleUI.hostChrome(root,'en-US');letterLocaleUI.updateLabels(root,'en-US');
   const target=root.querySelector('#mount');
   const denied={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}};
   const view=letterLocaleUI.mount(target,{initial:{document:'zh-TW',region:'TW'},languages:['en-SG'],storage:denied});
   const state=view.state();
   view.destroy();
   return [old!=null&&old===root.querySelector('#fresh svg'),root.querySelector('#fresh').textContent,root.querySelector('#formatBold b').textContent,
    root.querySelector('#quickTypes button').textContent,root.querySelector('textarea').value,root.querySelector('[data-la-template]').textContent,
    state.ui,state.document,state.unavailable,target.childNodes.length,root.querySelector('#chooseType span').textContent,
    root.querySelector('#typeFilter').placeholder,root.querySelector('#export').textContent];
  },toolbar+nav);
  assert.deepEqual(check,[true,'New','B','工作联系函','工作联系函','Elevator maintenance notice','en-SG','zh-Hant-TW',true,0,
   'All templates','Search templates','Export Word']);
  await by('catalogPanel').locator('summary').click();
  await select('ui').selectOption('en-US');
  await by('search').fill('elevator maint');
  assert.match(await by('names').textContent(),/Elevator maintenance notice/u);
  await by('catalogPanel').locator('summary').click();
  await by('fontPanel').locator('summary').click();
  await by('fontFile').setInputFiles({name:'malformed.ttf',mimeType:'font/ttf',buffer:Buffer.alloc(32)});
  await page.waitForFunction(s=>document.getElementById('fontCheck').textContent===s,l.text('en-US','error.font'));
  await by('forget').click();
  assert.equal(await by('fontCheck').textContent(),l.text('en-US','status.glyphUnknown'));
  const {collection}=require('./font-fixtures.cjs');
  await by('fontFile').setInputFiles({name:'fixture.ttc',mimeType:'font/collection',buffer:collection()});
  await by('face').waitFor({state:'visible'});
  assert.equal(await by('face').inputValue(),'');
  assert.equal(await by('fontCheck').textContent(),l.text('en-US','prompt.face'));
  await by('face').selectOption('0');
  assert.ok((await by('fontCheck').textContent()).includes('Basic Han'));
  await by('face').selectOption('1');
  assert.ok((await by('fontCheck').textContent()).includes('Plane Two'));
  assert.deepEqual(await screen(),expected);
  await by('forget').click();
  await by('fontPanel').locator('summary').click();
  await page.setViewportSize({width:820,height:700});await page.emulateMedia({colorScheme:'dark'});
  await select('ui').selectOption('pt-MO');await by('second').click();await settled();
  assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth&&
   document.querySelector('aside').scrollWidth<=document.querySelector('aside').clientWidth&&
   getComputedStyle(document.querySelector('.sheet')).backgroundColor==='rgb(255, 255, 255)'),true);
  assert.match(await by('stamp').textContent(),/dezembro de 2026$/u);
  await page.evaluate(()=>{document.getElementById('form').scrollTop=0});
  await page.screenshot({path:file('compact.png')});
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  console.log(JSON.stringify({test:'offline editor',case:'EX–A7',browser:browser.version(),downloads:files.length,
   languagePages:2,paragraphs:expected.length,roundTrip:true,lateReadProtected:true,uiFallback:true,externalRequests:network.length,
   unreadableDraftProtected:true,cancelledRemovalProtected:true,unknownFontMarked:true,collectionExplicit:true,rtlBlocked:true,result:'PASS'}));
 }finally{await browser.close()}
}
verify().catch(err=>{console.error(err);process.exitCode=1});
