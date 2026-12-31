'use strict';
const path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROMIUM_FOR_TEST});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:false});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const load=name=>page.addScriptTag({path:path.join(__dirname,'../../src/reading',name+'.js')});
  await load('academic-library');
  await page.evaluate(()=>{globalThis.originalCatalog=letterAcademicLibrary});
  await load('academic-supplement');
  await load('profiles');
  const result=await page.evaluate(async()=>{
   const api=letterAcademicSupplement,[item]=api.list(),prior=globalThis.letterAcademicLibrary;
   if(prior!==originalCatalog||api.list().length!==1||prior.get(item.id)!==null)throw Error('Catalog collision');
   const id=item.id;
   item.evidence[0].fields.push('size');
   api.get(id).rows.title.font='虚构';
   let blob;
   globalThis.download=value=>{blob=value};
   globalThis.letterStyles={open(){throw Error('No automatic formatting allowed')}};
   letterProfiles.open();
   const ui=k=>document.querySelector('#readingProfiles [data-ui="'+k+'"]');
   const list=ui('list');
   if(Array.from(list.options).filter(o=>o.text.includes('新疆大学')).length!==1||
      !Array.from(list.options).some(o=>o.text.includes('云南大学')))throw Error('Expected both independent sources exactly once');
   list.selectedIndex=Array.from(list.options).findIndex(o=>o.text.includes('新疆大学'));
   if(list.selectedIndex<0)throw Error('Candidate unavailable');
   list.dispatchEvent(new Event('change'));
   ui('nav').querySelector('[data-role="referenceEntry"]').click();
   const field=ui('fields').querySelector('[name="scope"]');
   const readonly=field.disabled&&ui('sources').querySelector('[name="locator"]').disabled;
   const disabled=ui('send').disabled;
   ui('export').click();
   const saved=JSON.parse(await blob.text());
   const transfer=new DataTransfer(),input=ui('file');
   transfer.items.add(new File([blob],'synthetic.profile.json'));
   input.files=transfer.files;
   await input.onchange({target:input});
   return {item:api.list()[0],unknown:api.get('unknown'),fresh:api.get(id),readonly,disabled,saved,
    displayed:field.value,restored:!ui('archive').hidden?false:ui('send').disabled&&ui('message').textContent===''};
  });
  assert.deepEqual(errors,[]);
  const {item,unknown,fresh,readonly,disabled,saved,displayed,restored}=result;
  assert.equal(unknown,null);
  assert.equal(item.posted,'2026-03-06');
  assert.equal(item.page.status,'unknown');
  assert.equal(saved.source.locator,'https://phy.xju.edu.cn/info/1027/1475.htm');
  assert.match(saved.scope.stage,/图书馆提交/);
  assert.equal(saved.verification,'pending');
  assert.deepEqual(saved.styles,{});
  assert.deepEqual(saved.rows,fresh.rows);
  assert.deepEqual(Object.keys(saved.rows),['title','abstract','keywords','referenceEntry']);
  assert.equal(displayed,saved.rows.referenceEntry.scope);
  assert.match(displayed,/15 篇.*总数另按文后全部条目/);
  assert.match(saved.rows.keywords.scope,/半角分号（;）/);
  assert.ok(readonly&&disabled&&restored);
  for(const [role,row] of Object.entries(saved.rows)){
   assert.deepEqual(Object.keys(row),['scope']);
   const proof=item.evidence.find(e=>e.role===role);
   assert.deepEqual(proof.fields,['scope']);
   assert.equal(proof.sourceUrl,saved.source.locator);
  }
  console.log('PASS XJU 2026 library submission: isolated read-only entry, four scope notes, export/reimport, no styles');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
