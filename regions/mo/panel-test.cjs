// Single offline UI smoke test. Only for an already available headless runtime.
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
  const dir=path.resolve(process.argv[2]);
  const browser=await chromium.launch({headless:true,executablePath:process.env.MO_HEADLESS_SHELL||undefined});
  try{
    const page=await browser.newPage({offline:true});
    await page.goto(pathToFileURL(path.join(dir,'macau.html')).href);
    const field=page.locator('[aria-label="正文"]');
    await field.fill('閱覽室照明測試。');
    await page.selectOption('#kind','proposta');
    await page.selectOption('#kind','oficio');
    assert.equal(await field.inputValue(),'閱覽室照明測試。');
    await field.fill('第一段\n第二段');
    assert.ok(await page.isDisabled('#word'));
    await field.fill('閱覽室照明測試。');
    assert.ok(await page.isEnabled('#word'),await page.locator('#status').innerText());
    const [download]=await Promise.all([page.waitForEvent('download',{timeout:5000}),page.click('#word')]);
    await download.saveAs(path.join(dir,'panel.docx'));
    await page.pdf({path:path.join(dir,'panel.pdf'),preferCSSPageSize:true,printBackground:true});
    console.log('Offline edit, switch, mismatch protection and export OK');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
