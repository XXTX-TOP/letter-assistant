'use strict';
// Only synthetic data, a new browser context and a fresh output folder.
const {chromium}=require('playwright-core');
const path=require('node:path'),assert=require('node:assert/strict'),fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const gb=require('../../../src/regions/en-GB/letters.js');
const examples=require('../../../src/regions/en-GB/examples.js');
(async()=>{
  const dir=path.resolve(process.argv[2]||'gb-print');
  fs.mkdirSync(dir,{recursive:true});
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
  try {
    const page=await browser.newPage({viewport:{width:1340,height:900},offline:true});
    const errors=[];
    page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
    const html=path.join(dir,'UK-letters.html');
    fs.writeFileSync(html,require('../../../src/regions/en-GB/build.cjs')(),{flag:'wx'});
    await page.goto(pathToFileURL(html).href);
    await page.waitForSelector('#field-date',{timeout:4000});
    const cap=await page.innerText('#caption');
    console.log(cap,await page.innerText('#status'));
    assert.ok(await page.isEnabled('#word')&&await page.isEnabled('#print'));
    for(const [kind,values] of Object.entries(examples)){
      await page.selectOption('#kind',kind);
      await page.click('#sample');
      await page.selectOption('#language','1');
      assert.equal(await page.inputValue('#field-subject'),values.subject);
      assert.equal(await page.getAttribute('#paper','lang'),'en-GB');
      await page.selectOption('#language','0');
      assert.deepEqual(await page.locator('#paper > *').allTextContents(),gb.blocks({kind,values}).map(b=>b.text));
      const dl=page.waitForEvent('download',{timeout:4000});
      await page.click('#word');
      await (await dl).saveAs(path.join(dir,kind+'.docx'));
      await page.pdf({path:path.join(dir,kind+'.pdf'),preferCSSPageSize:true,tagged:true});
    }
    await page.fill('#field-subject','A & B <C>');
    await page.selectOption('#kind','reply');
    await page.selectOption('#kind','decision');
    assert.equal(await page.innerText('#paper h1'),'A & B <C>');
    await page.selectOption('#kind','reply');
    const lines=Array.from({length:35},(_,i)=>
      'Check '+(i+1)+' — We inspected the entrance, handrail and path. We recorded the condition of each fitting.');
    await page.fill('#field-detail',lines.join('\n'));
    await page.fill('#field-subject','Repairs & access <sample>');
    await page.pdf({path:path.join(dir,'stress.pdf'),preferCSSPageSize:true,tagged:true});
    await page.goto(pathToFileURL(path.resolve(__dirname,'../../../src/regions/en-GB/index.html')).href);
    await page.waitForSelector('#field-date');
    assert.ok(await page.isDisabled('#word'));
    assert.match(await page.innerText('#status'),/offline edition/);
    await page.fill('#field-date','2026-09-22');
    assert.ok(await page.isDisabled('#sample'));
    await page.addInitScript(()=>Object.defineProperty(window,'FontFace',{value:undefined}));
    await page.goto(pathToFileURL(html).href);
    await page.waitForSelector('#field-date');
    assert.match(await page.innerText('#status'),/supported local font/);
    assert.ok(await page.isDisabled('#word')&&await page.isDisabled('#print'));
    console.log('PASS missing writer, date protection, unsupported font discovery');
    assert.deepEqual(errors,[]);
    console.log('PASS field changes, template selection, UI language, draft isolation, downloads and tagged print');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
