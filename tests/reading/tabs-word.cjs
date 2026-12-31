'use strict';
// One synthetic DOCX, a second view and a final-marked variant. No editor or user files.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const src=path.resolve(__dirname,'../../src');
const read=name=>fs.readFileSync(path.join(src,name),'utf8');
const json=name=>JSON.stringify(require(path.join(src,name+'.json')));
async function test(browser){
 const context=await browser.newContext({acceptDownloads:false});
 const errors=[];
 context.on('weberror',e=>errors.push(e.error().message));
 await context.route('**/*',route=>route.fulfill({contentType:'text/html',body:
  '<style>'+read('document-center/chrome.css')+read('reading/tabs.css')+'</style>'+
  '<body class="laHome"><div id="documentRoot"></div></body>'}));
 const page=await context.newPage();
 page.setDefaultTimeout(3500);
 await page.goto('https://tabs.invalid/');
 await page.addScriptTag({content:read('document-center/launch.js')});
 for(const name of ['layout','font-library','marks','letter','rectification','maintenance','request','daily',
  'contract-text','contract','resident','interview','assessment','forms','docx','vendor/inflate',
  'word-archive','word-style','word-forms','word-source','word-review','word-template',
  'smart-format/source','smart-format/detect','smart-format/plan','smart-format/engine','reading/tabs']){
  const content=read(name+'.js').replace("'%%PRINT_RULES%%'",()=>json('print-rules'))
   .replace("'%%WORD_FIELDS%%'",()=>json('word-fields')).replace("'%%FACES%%'",()=>JSON.stringify(json('faces')));
  await page.addScriptTag({content});
 }
 assert.deepEqual(errors,[]);
 const [source,issued]=await page.evaluate(async()=>{
  if(!letterTabs.open())throw Error('workspace');
  const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const p=text=>'<w:p><w:r><w:t>'+text+'</w:t></w:r></w:p>';
  async function build(status){
   const blob=await makeDocx({},{}).packParts([
    ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
     '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
     '<Default Extension="png" ContentType="image/png"/>'+
     '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
     '<Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/media/sample.png',from64(document.createElement('canvas').toDataURL())],
    ['word/document.xml','<w:document xmlns:w="'+w+'"><w:body>'+status+p('关于蓝钟测试的通知')+
     '<w:tbl><w:tr><w:tc>'+p('非正文数据')+'</w:tc></w:tr></w:tbl>'+
     p('请核对蓝钟名册。')+p('下一段仅作演示。')+'<w:sectPr/></w:body></w:document>']
   ]);
   return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }
  return [await build(''),await build(p('状态：已签发'))];
 });
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 const tab=name=>page.locator('.lt-tab').filter({hasText:name});
 const view=page.locator('.lt-word-text:visible');
 const picker=page.waitForEvent('filechooser');
 await click('打开 Word');
 const file=(name,bytes)=>({name,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:Buffer.from(bytes)});
 await (await picker).setFiles([file('甲.docx',source),file('乙.docx',source),file('丙.docx',issued)]);
 await page.locator('.lt-foot [role=status]').filter({hasText:'未打开'}).waitFor();
 const status=await page.locator('.lt-foot').innerText();
 assert.match(status,/已打开 2 份。未打开 丙.docx.*签发/);
 assert.equal(await page.locator('.lt-word-text').count(),2);
 assert.equal(await view.evaluate(el=>el.readOnly),true);
 assert.equal(await page.locator('input[accept=".docx"]').evaluate(el=>el.files.length),0);
 assert.equal(await page.getByRole('button',{name:'另存草稿'}).isDisabled(),true);
 await click('下一节');
 assert.equal(await view.inputValue(),'请核对蓝钟名册。\n下一段仅作演示。');
 await view.evaluate(el=>el.setSelectionRange(3,7));
 await tab('甲.docx').click();
 assert.equal(await view.inputValue(),'关于蓝钟测试的通知');
 await tab('乙.docx').click();
 await click('选中文字另起草稿');await click('取消');
 assert.equal(await page.locator('.lt-tab').count(),3);
 await click('选中文字另起草稿');await click('新建纯文字稿');
 assert.equal(await page.locator('.lt-body:visible').inputValue(),'蓝钟名册');
 await page.locator('.lt-body:visible').fill('临时摘录修改');
 await tab('乙.docx').click();
 assert.match(await view.inputValue(),/^请核对蓝钟名册/);
 await page.locator('.lt-resume').click();await click('同意并开启');
 await page.locator('.lt-foot [role=status]').filter({hasText:'已开启'}).waitFor();
 const point=await page.evaluate(()=>new Promise((resolve,reject)=>{
  const req=indexedDB.open('letter.tabs.recovery.v1');
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>{
   const db=req.result,get=db.transaction('session').objectStore('session').get('workspace');
   get.onsuccess=()=>{resolve(get.result);db.close()};
   get.onerror=()=>reject(get.error);
  };
 }));
 const doc=JSON.parse(point.text);
 assert.equal(doc.tabs.length,1);assert.equal(doc.active,JSON.parse(doc.tabs[0]).id);
 assert.deepEqual(doc.closed,[]);
 assert.doesNotMatch(JSON.stringify(point),/蓝钟|非正文数据|临时摘录|\.docx|iVBOR|UEsDB/);
 await click('关闭标签');
 assert.equal(await tab('乙.docx').count(),0);
 assert.equal(await page.getByRole('button',{name:'最近关闭 (0)'}).isDisabled(),true);
 await click('‹ 文档中心');
 assert.equal(await page.locator('.lt-body:visible').inputValue(),'临时摘录修改');
 assert.match(await page.locator('.lt-foot').innerText(),/摘录未另存/);
 assert.deepEqual(errors,[]);
 console.log('PASS DOCX: independent read-only sections, issued rejected, exact consented excerpt, no Word or excerpt in checkpoint, unsaved exit guarded');
}
(async()=>{
 const executablePath=process.env.CHROMIUM_FOR_TEST||process.argv[2];
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(executablePath?{executablePath}:{})});
 try{await test(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
