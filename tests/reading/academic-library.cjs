'use strict';
// One in-memory archive, no network, manuscript, operating-system dialog or disk download.
const path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROMIUM_FOR_TEST});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:false});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  for(const name of ['word-review','smart-format/engine','reading/profiles','reading/academic-library'])
   await page.addScriptTag({path:path.join(__dirname,'../../src',name+'.js')});
  const data=await page.evaluate(async()=>{
   const api=letterAcademicLibrary,[item]=api.list(),draft=api.get(item.id);
   item.page.top=0;
   draft.rows.body.font='测试修改';
   const fresh=api.get(item.id);
   let blob;
   globalThis.download=b=>{blob=b};
   globalThis.letterStyles={open(){throw Error('Unexpected application')}};
   letterProfiles.open();
   const ui=k=>document.querySelector('#readingProfiles [data-ui="'+k+'"]');
   const transfer=new DataTransfer();
   transfer.items.add(new File([JSON.stringify(fresh)],'synthetic.profile.json'));
   const input=ui('file');
   input.files=transfer.files;
   await input.onchange({target:input});
   if(ui('export').disabled)throw Error(ui('message').textContent||'Profile import failed');
   ui('export').click();
   return {item:api.list()[0],unknown:api.get('not-in-library'),fresh,
    disabled:ui('send').disabled,saved:JSON.parse(await blob.text())};
  });
  assert.deepEqual(errors,[]);
  const {item,fresh,saved}=data;
  assert.equal(data.unknown,null);
  assert.equal(item.page.top,30);
  assert.equal(item.year,'2016');
  assert.equal(item.verification,'pending');
  assert.equal(saved.source.locator,item.sourceUrl);
  assert.equal(saved.scope.major,item.discipline);
  assert.equal(saved.scope.year,item.year);
  assert.equal(saved.verification,'pending');
  assert.deepEqual(saved.rows,fresh.rows);
  assert.equal(saved.rows.body.font,'宋体');
  assert.equal(saved.rows.body.size,'12');
  assert.equal(saved.rows.body.rule,'auto');
  assert.equal(saved.rows.body.line,'1.5');
  assert.equal(saved.rows.chapter.size,'15');
  assert.equal(saved.rows.heading1,undefined);
  assert.equal(saved.rows.abstract.latin,undefined);
  assert.equal(saved.rows.tableCaption.align,'center');
  assert.ok(item.missing.some(m=>m.role==='body'&&m.fields.includes('indent')));
  for(const [k,row] of Object.entries(saved.rows)){
   const evidence=item.evidence.find(e=>e.role===k);
   assert.equal(evidence.sourceUrl,item.sourceUrl);
   assert.deepEqual(evidence.fields,Object.keys(row));
   assert.equal(row.indent,undefined);
  }
  assert.deepEqual(saved.styles,{});
  assert.equal(data.disabled,true);
  console.log('PASS one historical academic profile: source, isolated copies, import/export, no inferred styles');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
