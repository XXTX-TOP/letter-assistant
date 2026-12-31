// Single offline synthetic DOCX. Reuse the hosted Playwright/Chromium installation.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright-core');
const src=path.resolve(__dirname,'../../src');
(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,
  ...(process.env.CHROMIUM_FOR_TEST?{executablePath:process.env.CHROMIUM_FOR_TEST}:{})});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:false});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>errors.push(r.url()));
  await page.setContent('<!doctype html><html lang="zh"><body><div id="desk" hidden><div id="wordPaper"></div></div></body></html>');
  // Standalone host for wordView's observer. No active desk or draft is mounted.
  await page.evaluate(()=>{
   window.$=id=>document.getElementById(id);
   window.previewDeskWidth=desk=>desk.clientWidth;
  });
  const scripts=['layout','font-library','marks','letter','rectification','maintenance','request','daily',
   'contract-text','contract','resident','interview','assessment','forms','docx','vendor/inflate',
   'word-archive','word-style','word-sections','word-forms','word-source','word-review','word-template',
   'reading/latin-copy','reading/page-copy','reading/grid-copy','reading/footer-copy','word-view','reading/styles','smart-format/source','smart-format/detect','smart-format/plan','smart-format/engine','reading/word-batch'];
  const json=name=>JSON.stringify(require(path.join(src,name+'.json')));
  for(const name of scripts){
   const content=require('node:fs').readFileSync(path.join(src,name+'.js'),'utf8')
    .replace("'%%PRINT_RULES%%'",()=>json('print-rules'))
    .replace("'%%WORD_FIELDS%%'",()=>json('word-fields'))
    .replace("'%%FACES%%'",()=>JSON.stringify(json('faces')));
   await page.addScriptTag({content});
  }
  await page.addStyleTag({path:path.join(src,'reading/styles.css')});
  await page.addStyleTag({path:path.join(src,'reading/word-batch.css')});
  assert.deepEqual(errors,[]);
  await page.evaluate(()=>letterStyles.open({name:'页码核对',footer:{position:'outside',style:'of',font:'宋体',size:12.5},grid:{rows:23,columns:null},
   profile:{body:{...letterSmartFormat.profile('office').body,font:'宋体',size:15,indent:600}},
   layout:{paper:'Letter',w:12240,h:15840,t:1234,b:1234,l:1000,r:1000}}));
  await page.click('#letterStylesPanel button[name=select]');
  assert.equal(await page.evaluate(()=>letterStyles.current().profile.body.size),15);
  await page.evaluate(async()=>{
   const api=letterSmartFormat;
   const text=api.text('关于核对样本的通知\n请各组核对样本清单，按序登记并归还。\n请保留本段原有格式。');
   const edits=new Map(text.blocks.map((b,i)=>[b.id,{use:true,confirmed:true,type:i?'body':'title'}]));
   const {blob}=await api.output(text,'office',null,edits);
   const layout={paper:'A4',w:11906,h:16838,t:1500,b:1500,l:1300,r:1300};
   const paged=await letterPageCopy.apply(blob,layout);
   const original=await letterGridCopy.apply(paged,layout,{rows:28,columns:null});
   const load=blob=>wordSource.open(new File([blob],'样稿.docx'));
   const source=await load(original);
   window.fixture={original,load,source,requests:[],calls:0,fail:false};
   const writer=globalThis.letterFooterCopy;
   globalThis.letterFooterCopy={async apply(input,options){
    fixture.calls++;
    if(fixture.fail)throw Error('合成写入失败');
    return writer.apply(input,options);
   }};
   window.download=(blob,name)=>{fixture.requests.push({blob,name});return true};
  });
  const panel=page.locator('#letterWordBatch');
  const button=name=>panel.getByRole('button',{name,exact:true});
  const footer=panel.getByRole('checkbox',{name:'仅为本稿副本添加页码'});
  const para=panel.getByRole('checkbox',{name:'第 2 段',exact:true});
  const ready=async()=>{
   await panel.locator('header button:last-of-type:enabled').waitFor();
   assert.deepEqual(errors,[]);
   return panel.locator('.wb-error').allTextContents();
  };
  async function open(reopen=false){
   await page.evaluate(reopen=>{
    letterWordBatch.open();
    const transfer=new DataTransfer(),input=document.querySelector('#letterWordBatch input[type=file]');
    const file=reopen?fixture.requests.at(-1).blob:fixture.original;
    transfer.items.add(new File([file],'样稿.docx'));input.files=transfer.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
   },reopen);
   assert.deepEqual(await ready(),[]);
   assert.equal(await panel.locator('input:checked').count(),0);
  }
  async function save(){
   await button('确认生成 1 份副本').click();
   assert.deepEqual(await ready(),[]);
   await button('另存副本').click();
   assert.deepEqual(await ready(),[]);
   await button('关闭').click();
   await panel.waitFor({state:'detached'});
  }
  await open();
  await button('选中全部可用段落').click();
  assert(await para.isChecked());
  assert(!(await footer.isChecked()));
  await button('清空选择').click();
  await para.check();
  await button('核对所选').click();
  assert.equal(await footer.count(),0);
  await save();
  assert.deepEqual(await page.evaluate(async()=>{
   const {source,requests,load,calls}=fixture,copy=await load(requests[0].blob);
   return [calls,copy.pkg.footers.size,copy.paras[1].style.size,source.paras[1].style.size,
    copy.pkg.source.slice(copy.pkg.source.indexOf('<w:sectPr>'))===source.pkg.source.slice(source.pkg.source.indexOf('<w:sectPr>'))];
  }),[0,0,15,14,true]);
  await open();
  await footer.check();
  await button('清空选择').click();
  assert(!(await footer.isChecked()));
  await footer.check();
  const profile=panel.locator('select');
  await profile.selectOption('office');
  assert.deepEqual(await ready(),[]);
  assert.equal(await footer.count(),0);
  await profile.selectOption('current');
  assert.deepEqual(await ready(),[]);
  assert(!(await footer.isChecked()));
  await footer.check();
  await button('选中可用正文').click();
  assert(await footer.isChecked());
  await button('清空选择').click();
  await para.check();await footer.check();
  await button('核对所选').click();
  assert(await footer.isDisabled()&&await footer.isChecked());
  assert.match(await panel.locator('section').innerText(),/外侧.*第 X 页 共 Y 页.*宋体.*12\.5 磅/);
  await page.evaluate(()=>{fixture.fail=true});
  await button('确认生成 1 份副本').click();
  assert.match((await ready()).join(''),/页码未写入.*合成写入失败/);
  assert.equal(await button('另存副本').count(),0);
  assert.equal(await page.evaluate(()=>fixture.requests.length),1);
  await page.evaluate(()=>{fixture.fail=false});
  await button('仅重试本件').click();
  assert(await para.isChecked()&&await footer.isChecked());
  await save();
  const proof=await page.evaluate(async()=>{
   const {load,requests,source,original,calls}=fixture;
   const plain=await load(requests[0].blob),numbered=await load(requests[1].blob);
   const {pkg}=numbered;
   const all=(node,k)=>wordStyle.all(node,k),attr=wordStyle.attr;
   const fields=[...pkg.footers.values()].map(path=>{
    const doc=pkg.xml(path);
    return [attr(all(doc,'jc')[0]),all(doc,'instrText').map(n=>n.textContent.trim()),attr(all(doc,'sz')[0])];
   });
   const doc=pkg.doc.cloneNode(true);
   for(const n of all(doc,'footerReference'))n.remove();
   return {calls,fields,original:(await load(original)).pkg.source===source.pkg.source,
    same:doc.isEqualNode(plain.pkg.doc),grid:all(doc,'docGrid').length,width:attr(all(doc,'pgSz')[0],'w')};
  });
  assert.deepEqual(proof,{calls:2,fields:[['right',['PAGE','NUMPAGES'],'25'],['left',['PAGE','NUMPAGES'],'25']],
   original:true,same:true,grid:1,width:'11906'});
  await open(true);
  assert(await footer.isDisabled());
  assert.match(await panel.innerText(),/页码不可用.*页眉、页脚/);
  await button('选中全部可用段落').click();
  assert(!(await footer.isChecked()));
  assert.equal(await page.evaluate(()=>fixture.calls),2);
  await button('关闭').click();await panel.waitFor({state:'detached'});
  // Probe preflight only. Reuse the same in-memory source and inspect the
  // real Word model after each change; do not create any further archives.
  await page.evaluate(async()=>{
   const api=letterSmartFormat,{source,original}=fixture;
   const file=new File([original],'样稿.docx'),ns=source.pkg.doc.documentElement.namespaceURI;
   const scenarios={
    header:(s,p,make)=>s.prepend(make('headerReference')),
    columns:(s,p,make)=>{const c=make('cols');c.setAttributeNS(ns,'w:num','2');s.prepend(c)},
    sections:(s,p,make)=>s.before(make('sectPr')),
    field:(s,p,make)=>p.append(make('fldSimple')),
    signature:(s,p,make)=>p.append(make('signatureLine')),
    final:(s,p)=>{wordStyle.all(p,'t')[0].textContent='已签发'}
   };
   for(const [kind,alter] of Object.entries(scenarios)){
    const doc=source.pkg.doc.cloneNode(true);
    alter(wordStyle.all(doc,'sectPr')[0],wordStyle.all(doc,'p')[0],k=>doc.createElementNS(ns,'w:'+k));
    const pkg={...source.pkg,doc,source:new XMLSerializer().serializeToString(doc)};
    const view=api.inspectWord(wordSource.describe(pkg,file),file.name);
    // Override only the file reader for this scan; inspect and UI are real.
    globalThis.letterSmartFormat={...api,file:async()=>view};
    try{
     letterWordBatch.open();
     const dialog=document.querySelector('#letterWordBatch'),input=dialog.querySelector('input[type=file]');
     const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;
     input.dispatchEvent(new Event('change',{bubbles:true}));
     const close=dialog.querySelector('header button:last-of-type');
     for(let i=0;i<100&&close.disabled;i++)await new Promise(resolve=>setTimeout(resolve,5));
     if(close.disabled)throw Error('预检未结束 '+kind);
     const footer=dialog.querySelector('input[aria-label="仅为本稿副本添加页码"]');
     const error=dialog.querySelector('.wb-error')?.textContent||'';
     if(footer?(!footer.disabled||footer.checked):!/已签发|不支持的结构/.test(error))
      throw Error(kind+' must be read-only: '+error);
     const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
     close.click();await closed;
    }finally{globalThis.letterSmartFormat=api}
   }
   if(fixture.calls!==2||fixture.requests.length!==2)throw Error('预检期间不能调用写入或另存');
  });
  assert.deepEqual(errors,[]);
  console.log('PASS word-footers: opt-in per file, selection reset, retry, PAGE/NUMPAGES, original page/grid intact, existing footer and six unsafe cases blocked');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
