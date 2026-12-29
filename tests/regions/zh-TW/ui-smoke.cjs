// One self-contained local sample. No web server, font downloads or system print calls.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const tw=require('../../../src/regions/zh-TW');
async function main() {
  const [input,target]=process.argv.slice(2);
  if (!input||!target) throw Error('請指定 HTML 和新的輸出目錄。');
  const out=f=>path.join(target,f);
  fs.mkdirSync(target);
  const browser=await chromium.launch({headless:true,executablePath:process.env.TW_HEADLESS||undefined,
    args:['--disable-background-networking','--disable-component-update']});
  try {
    const page=await browser.newPage({viewport:{width:1400,height:1010},acceptDownloads:true,offline:true,locale:'zh-TW'});
    const errors=[],external=[];
    page.setDefaultTimeout(4500);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    page.on('request',req=>{if (/^https?:/i.test(req.url())) external.push(req.url());});
    const frame=async()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const click=name=>page.getByRole('button',{name,exact:true}).click();
    const download=async(name,file)=>{
      const next=page.waitForEvent('download');
      await click(name);
      await (await next).saveAs(out(file));
    };
    await page.goto(pathToFileURL(path.resolve(input)).href);
    await click('匯出 Word');
    assert.equal(await page.evaluate(()=>document.activeElement.name),'issuer');
    await click('載入範例');
    await frame();
    const sample=tw.sample(),fields=page.locator('.tw-field [name]');
    assert.equal(await fields.count(),tw.fields.length);
    assert.equal(await page.locator('.tw-sheet').count(),1);
    await page.locator('.tw-variant').selectOption('電子發文函');
    assert.equal(await page.locator('[name=channel]').inputValue(),'電子發文函');
    await frame();
    assert(await page.locator('[name=signature]').isDisabled());
    assert.equal(await page.locator('[data-tw-field=signature]').count(),0);
    await page.locator('.tw-variant').selectOption('紙本函');
    await page.locator('[name=subject]').fill('會勘位置 <甲> & 乙，請查照。');
    await frame();
    assert.equal(await page.locator('[data-tw-field="subject"]').textContent(),'主旨：會勘位置 <甲> & 乙，請查照。');
    const files=page.locator('[data-tw-field="attachments"]');
    assert.deepEqual(await files.allTextContents(),['附件：',...sample.attachments.split('\n').map((s,i)=>'附件'+(i+1)+'　'+s)]);
    await files.filter({hasText:'附件2'}).click();
    assert.equal(await page.evaluate(()=>document.activeElement.name),'attachments');
    await page.locator('[name=subject]').fill(sample.subject);
    await download('儲存草稿','sample.tw-letter.json');
    assert.deepEqual(tw.readDraft(fs.readFileSync(out('sample.tw-letter.json'),'utf8')),sample);
    page.once('dialog',dialog=>dialog.accept());
    await click('新稿');
    assert.equal(await page.locator('[name=subject]').inputValue(),'');
    await page.locator('input[type=file]').setInputFiles(out('sample.tw-letter.json'));
    await page.waitForFunction(()=>document.querySelector('.tw-status').textContent==='已開啟草稿。');
    const reopened=await fields.evaluateAll(arr=>Object.fromEntries(arr.map(f=>[f.name,f.value])));
    assert.deepEqual(reopened,sample);
    await page.locator('.tw-face').selectOption(process.env.TW_FACE||'BiauKaiTC');
    await frame();
    await download('匯出 Word','sample.docx');
    await page.evaluate(()=>{
      document.querySelectorAll('.tw-part').forEach((x,i)=>x.open=i<2);
      document.querySelector('.tw-panel').scrollTop=0;
      document.activeElement.blur();
    });
    await frame();
    const bounds=await page.evaluate(()=>{
      const p=document.querySelector('.tw-sheet'),body=p.querySelector('.tw-body');
      return {pageHeight:p.offsetHeight,contentHeight:body.offsetHeight,
        unscaledLimit:Math.floor(247*96/25.4),sheets:document.querySelectorAll('.tw-sheet').length};
    });
    assert(bounds.contentHeight<=bounds.unscaledLimit);
    await page.screenshot({path:out('editor.png')});
    await page.pdf({path:out('preview.pdf'),preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
    // A single deliberately long paragraph exposes clipping or duplicate characters.
    const contents='請確認會勘區段及日期，保留原始量測紀錄。'.repeat(48);
    await page.locator('[name=explanation]').fill(contents);
    await frame();
    const actual=await page.locator('[data-tw-field="explanation"]').allTextContents();
    assert.equal(actual.join(''),'說明：'+contents);
    assert(actual.length>=2);
    assert(await page.locator('.tw-sheet').count()>1);
    assert.equal(await page.locator('.tw-archive').count(),1);
    const sizes=await page.locator('.tw-body').evaluateAll(ns=>ns.map(n=>n.offsetHeight));
    assert(sizes.every(n=>n<=bounds.unscaledLimit+1));
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    console.log(JSON.stringify({engine:browser.version(),...bounds,fields:tw.fields.length,
      reopened:true,overflowCase:sizes,external:external.length,errors:errors.length,word:true,print:true}));
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
