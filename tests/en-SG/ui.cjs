// Offline, isolated, no print dialogue. Point CHROMIUM at a headless shell.
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {chromium}=require('playwright-core');
(async()=>{
  if(!process.env.CHROMIUM) throw Error('Set CHROMIUM to the installed headless shell.');
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM});
  try {
    const page=await browser.newPage({offline:true,viewport:{width:1240,height:920}});
    const errors=[];
    page.setDefaultTimeout(3000);
    page.on('pageerror',e=>errors.push(e.message));
    const out=path.resolve(process.argv[2]);
    await page.goto(pathToFileURL(path.join(out,'en-SG.html')).href);
    assert.deepEqual(errors,[]);
    const kind=page.locator('[name=kind]'), example=page.locator('[data-example]');
    assert.equal(await page.locator('[name=issuer]').inputValue(),'');
    await example.click();
    await page.locator('[name=subject]').fill('Delivery & access <new>');
    assert.ok(await example.isDisabled());
    for(const id of ['notification','certificate']){
      await kind.selectOption(id);
      assert.equal(await page.locator('[name=issuer]').inputValue(),'');
      await example.click();
      assert.ok(await page.locator('form').evaluate(f=>f.checkValidity()));
    }
    await kind.selectOption('letter');
    assert.ok((await page.locator('article').textContent()).includes('Delivery & access <new>'));
    assert.equal(await page.locator('article new').count(),0);
    await page.locator('[name=postcode]').fill('1234');
    assert.equal(await page.locator('form').evaluate(f=>f.checkValidity()),false);
    await page.locator('[name=postcode]').fill('012345');
    assert.equal(await page.locator('[name=issued] + small').textContent(),'4 February 2027');
    await page.locator('.sg-controls').evaluate(panel=>panel.scrollTop=0);
    await page.screenshot({path:path.join(out,'editor.png')});
    const download=page.waitForEvent('download');
    await page.locator('[data-word]').click();
    await (await download).saveAs(path.join(out,'edited.docx'));
    await page.pdf({path:path.join(out,'edited.pdf'),preferCSSPageSize:true,displayHeaderFooter:false});
    await page.setViewportSize({width:380,height:750});
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await page.evaluate(()=>{
      // Simulate a system where none of the preferred fonts can be measured.
      HTMLCanvasElement.prototype.getContext=()=>null;
      mountEnSG(document.querySelector('main'));
    });
    assert.match(await page.locator('[data-font]').textContent(),/may be missing/);
    assert.ok(await page.locator('[data-word]').isDisabled());
    assert.ok(await page.locator('[data-print]').isDisabled());
    assert.deepEqual(errors,[]);
    console.log('Offline selector, field isolation, input validation, Word download, print CSS, narrow screen and missing adapters passed');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
