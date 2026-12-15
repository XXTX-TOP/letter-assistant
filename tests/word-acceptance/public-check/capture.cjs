// One synthetic document through the existing Open Draft and Export Word buttons.
// Uses a temporary browser context. No OS print UI, Word, WPS or local profile.
'use strict';
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

const digest = data => createHash('sha256').update(data).digest('hex');
async function capture(html,output,draft,name,selector,measure) {
  const executablePath = process.env.LA_HEADLESS_SHELL;
  assert.match(path.basename(executablePath || ''), /^(?:chrome-headless-shell|headless_shell)(?:\.exe)?$/);
  const data = await fs.readFile(draft), input=JSON.parse(data);
  const htmlURL = pathToFileURL(path.resolve(html)).href;
  await fs.mkdir(output,{recursive:false});
  const put = (name,bytes)=>fs.writeFile(path.join(output,name),bytes,{flag:'wx'});
  await put(name+'.json',data);
  const browser = await chromium.launch({headless:true,executablePath,
    args:['--disable-background-networking']});
  try {
    const warnings=[];
    const page = await browser.newPage({acceptDownloads:true,offline:true,serviceWorkers:'block',
      viewport:{width:1400,height:935}});
    page.setDefaultTimeout(12500);
    page.on('dialog', async d=>{warnings.push('Unexpected dialog: '+d.type());await d.dismiss()});
    page.on('pageerror', e=>warnings.push(e.message.slice(0,140)));
    await page.route('**/*',route=>{
      const url=route.request().url();
      if(url===htmlURL || url.startsWith('blob:') || url.startsWith('data:'))return route.continue();
      warnings.push('Unexpected request');return route.abort();
    });
    await page.goto(htmlURL);
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.click('#open')]);
    await picker.setFiles(draft);
    await page.locator(selector).filter({hasText:input.title||input.subject}).waitFor();
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    // Ensure the browser finishes decoding lazy, off-screen page images.
    for(const image of await page.locator('#sheets .paper img').all()){
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(img=>img.decode());
    }
    const [download]=await Promise.all([page.waitForEvent('download'),page.click('#export')]);
    assert.equal(await download.failure(),null);
    const docx=await fs.readFile(await download.path());
    await put(name+'.docx',docx);
    await page.emulateMedia({media:'print'});
    const pages=await page.locator('#sheets .paper').evaluateAll(measure);
    const pdf=await page.pdf({printBackground:true,preferCSSPageSize:true,format:'A4',displayHeaderFooter:false});
    await put(name+'-preview.pdf',pdf);
    const record={source:'Desktop web preview under headless Chromium. Not Word, WPS or native macOS.',
      version:browser.version(),htmlSHA256:digest(await fs.readFile(html)),docxSHA256:digest(docx),
      draftSHA256:digest(data),previewPDFSHA256:digest(pdf),pages,warnings};
    await put('preview.json',JSON.stringify(record,null,2));
    assert.deepEqual(warnings,[]);
    return {record,input,pages};
  }finally{
    await browser.close();
  }
}
module.exports=capture;
