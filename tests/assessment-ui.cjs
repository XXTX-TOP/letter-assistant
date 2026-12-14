'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),path=require('node:path'),fs=require('node:fs/promises');
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.argv[3]||'chrome'});
 try{
  const p=await browser.newPage({offline:true,acceptDownloads:true,colorScheme:'dark',viewport:{width:1328,height:923}});
  p.setDefaultTimeout(10000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.on('dialog',d=>d.accept());
  await p.goto(pathToFileURL(path.resolve(process.argv[2])).href);
  await p.waitForSelector('#wfAssessment');
  const sheet=()=>p.evaluate(()=>projectDocs.normalize(projectUI.get()).sheet);
  const fill=(k,s)=>p.fill('#sheetFields [data-sheet="'+k+'"]',s);
  const pages=p.locator('#sheets .paper');
  const check=async(id)=>{
   await p.waitForFunction(id=>$('sheets').textContent.split(id).length===3,id);
   assert.equal(await pages.count(),1);
   const visible=await pages.first().innerText();
   assert.match(visible,/存根/);assert.match(visible,/回执/);
   assert.equal((visible.match(/员工签名/g)||[]).length,2);
   assert.equal(await p.locator('#sheets .workTable').count(),2);
  };
  const round=async kind=>{
   const before=await sheet();
   await p.uncheck('#wfEmbed');
   const wait=p.waitForEvent('download');
   await p.click('#export');
   const doc=await wait;assert(doc.suggestedFilename().includes(kind));
   const buffer=await fs.readFile(await doc.path());
   await p.setInputFiles('#pickWord',{name:kind+'.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer});
   await p.waitForFunction(()=>!$('importWord').disabled&&!$('wordPanel').hidden);
   assert.match(await p.innerText('#toForm'),new RegExp(kind));
   const guarded=await p.evaluate(async bytes=>{
    const file=new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],'test.docx');
    const m=await wordSource.open(file);
    const r=m.tables[1].rows;
    const val=r[0][7].ps[0].parts[0],old=val.value;
    val.value='000999';
    const refused=async()=>{try{await wordForms.convert(m,{});return ''}catch(e){return e.message}};
    const a=await refused();val.value=old;
    const sig=r[4][0].ps[1].parts[0],blank=sig.value;sig.value+='签名示例';
    const b=await refused();sig.value=blank;
    const doc=m.pkg.doc,ns=doc.documentElement.namespaceURI;
    const ref=doc.createElementNS(ns,'w:footerReference');
    ref.setAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','r:id','footer');
    doc.getElementsByTagNameNS(ns,'sectPr')[0].appendChild(ref);
    m.pkg.footers.set('footer','word/footer1.xml');
    const original=m.pkg.xml;
    const foot=new DOMParser().parseFromString('<w:ftr xmlns:w="'+ns+'"><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr><w:r><w:rPr/></w:r></w:p></w:ftr>','application/xml');
    m.pkg.xml=(path,limit)=>path==='word/footer1.xml'?foot:original(path,limit);
    const c=await refused();
    foot.documentElement.appendChild(foot.createElementNS(ns,'w:drawing'));
    return [a,b,c,await refused()];
   },buffer.toString('base64'));
   assert.match(guarded[0],/不一致/);assert.match(guarded[1],/签名/);
   assert.equal(guarded[2],'');assert.match(guarded[3],/保留原稿/);
   await p.click('#toForm');
   assert(await p.isHidden('#wordPanel'),await p.innerText('#flash'));
   assert.deepEqual(await sheet(),before);
  };
  assert.equal(await p.inputValue('#wfAssessment'),'考核单');
  await p.click('#wfToday');assert.equal((await sheet()).day,await p.evaluate(()=>letterTools.today()));
  for(const [k,s]of Object.entries({employee:'示例甲',department:'工程管理部',position:'测试岗',employeeId:'000132',day:'2024-02-29',
   detail:'示例事项\n第二段 A & B',basis:'依据示例',result:'待核对',comment:'示例意见',maker:'示例乙'}))await fill(k,s);
  await p.click('#sheetFields details summary');await fill('formNumber','TEST-02');await fill('effectiveOn','2023-03-01');
  await check('000132');
  if(process.env.NOTICE_PROOF)await p.screenshot({path:path.join(process.env.NOTICE_PROOF,'assessment.png')});
  await round('考核单');
  await fill('detail','模拟长行。\n'.repeat(12)+'末行');
  await p.waitForFunction(()=>document.querySelectorAll('#sheets .paper').length===2);
  for(const page of await pages.all()){
   const visible=await page.innerText();
   assert.match(visible,/员工签名/);assert.match(visible,/审批/);
  }
  await p.selectOption('#wfAssessment','警告通知书');
  assert.equal((await sheet()).employeeId,'');
  assert.equal((await sheet()).level,'');
  for(const [k,s]of Object.entries({day:'2024-02-29',employee:'示例乙',employeeId:'000137',detail:'事实示例',basis:'依据待核对',times:'2'}))await fill(k,s);
  await p.selectOption('[data-sheet=level]','首次');await check('000137');
  await p.waitForFunction(()=>$('sheets').textContent.includes('首次（√）'));
  assert.match(await pages.innerText(),/JL-RS-50/);
  if(process.env.NOTICE_PROOF)await p.screenshot({path:path.join(process.env.NOTICE_PROOF,'warning.png')});
  await round('警告通知书');
  assert.deepEqual(errors,[]);
  console.log('One form to two copies, long input, independent drafts, Word re-import, mismatch and signature guards OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
