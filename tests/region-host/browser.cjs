// Run against the built ordinary editor only on the hosted regression runner.
'use strict';
require('../hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs/promises');

async function check() {
  const browser=await chromium.launch({headless:true,channel:process.argv[3] || 'chrome'});
  try {
    const page=await browser.newPage({offline:true,acceptDownloads:true,locale:'zh-CN',viewport:{width:1400,height:910}});
    const errors=[],network=[],downloads=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if (/^https?:/i.test(r.url())) network.push(new URL(r.url()).protocol)});
    page.on('dialog',d=>d.accept());
    page.on('download',d=>downloads.push(d.suggestedFilename()));
    page.setDefaultTimeout(8000);
    await page.goto(pathToFileURL(process.argv[2]).href+'#editor');
    assert.equal(await page.locator('#laRegionalDialog').count(),0,'ordinary editing must leave the regional workspace idle');
    assert.equal(await page.evaluate(()=>letterRegional.hasUnsaved()),false);
    const ordinary='独立主稿 · 未保存的末字';
    await page.locator('#body').fill(ordinary);
    await page.locator('#body').evaluate(field=>{field.focus();field.setSelectionRange(2,6)});
    await page.locator('#laRegionalButton').click();
    const editor=page.locator('#laRegionalDialog');
    const controls=editor.locator('#laR-fields');
    const field=k=>controls.locator('[name="'+k+'"]');
    const action=name=>editor.locator('[data-action="'+name+'"]');
    const pick=editor.locator('#laR-template');
    const ids=await pick.locator('option').evaluateAll(rows=>rows.map(r=>r.value));
    assert.equal(ids.length,20);
    assert.equal(new Set(ids).size,20);
    for (const id of ids) {
      await pick.selectOption(id);
      assert.equal(await pick.inputValue(),id);
      assert(await controls.locator('textarea').count()>0,id);
      assert.equal(await editor.locator('#laR-size').textContent(),
        ['block','state-letter','state-memo','fhwa-memo'].includes(id)?'Letter':'A4');
    }
    await pick.selectOption('business-locales/v1/函');
    await field('document').selectOption('zh-Hant-MO');
    await field('secondary').selectOption('pt-MO');
    const values={'first.title':'示例活動','first.to':'測試部門','first.sender':'示例組',
      'first.body':'本頁保留原文。\n<a href="https://example.invalid">示例</a>',
      'second.title':'Actividade','second.to':'Equipa','second.sender':'Grupo',
      'second.body':'Confirme a sessão.'};
    for(const [k,s] of Object.entries(values))await field(k).fill(s);
    await editor.locator('#laR-pages').getByText('Confirme a sessão.',{exact:true}).waitFor();
    assert.equal(await editor.locator('#laR-pages a').count(),0);
    await field('second.body').focus();
    const caret=()=>field('second.body').evaluate(n=>[n.selectionStart,n.selectionEnd,n.value]);
    await field('second.body').evaluate(n=>n.setSelectionRange(3,6));
    const before=await caret();
    await page.evaluate(()=>letterAppLocale.setUI('en-US'));
    assert.deepEqual(await caret(),before);

    let event=page.waitForEvent('download');
    await page.keyboard.press('Control+s');
    const draft=await event;
    assert.match(draft.suggestedFilename(),/\.region\.json$/);
    const buffer=await fs.readFile(await draft.path());
    assert.equal(JSON.parse(buffer).second.body,values['second.body']);
    await pick.selectOption('tw-letter');
    await field('issuer').fill('虛構機構');
    const pending=page.waitForEvent('filechooser');
    await action('open').click();
    await (await pending).setFiles({name:draft.suggestedFilename(),mimeType:'application/json',buffer});
    await field('second.title').waitFor();
    assert.equal(await field('first.body').inputValue(),values['first.body']);
    event=page.waitForEvent('download');
    await action('export').click();
    const word=await event;
    assert.match(word.suggestedFilename(),/\.docx$/);
    assert((await fs.stat(await word.path())).size>1024);
    await page.keyboard.press('Control+p');
    assert.equal(await page.evaluate(()=>letterRegional.hasUnsaved()),true);
    await pick.selectOption('tw-letter');
    assert.equal(await field('issuer').inputValue(),'虛構機構');
    await action('close').click();
    assert.equal(await page.locator('#body').inputValue(),ordinary);
    assert.deepEqual(await page.locator('#body').evaluate(field=>
      [document.activeElement===field,field.selectionStart,field.selectionEnd]),[true,2,6]);
    assert.equal(await page.evaluate(()=>letterRegional.isOpen()),false);
    // The centre and the ordinary form share the existing regional importer.
    // This covers both a previously frozen dialog and a cold centre launch.
    const item={name:draft.suggestedFilename(),mimeType:'application/json',buffer};
    const openFromHome=async()=>{
      const button=page.locator('#documentRoot [data-lc-action="pick"]').first();
      const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button.click()]);
      await chooser.setFiles(item);
      await editor.waitFor({state:'visible'});
      await page.waitForFunction(()=>!letterDocumentCenter.state().home &&
        document.querySelector('#laRegionalDialog div').shadowRoot.activeElement?.id==='laR-template');
      assert.equal(await field('first.body').inputValue(),values['first.body']);
      assert.equal(await field('second.body').inputValue(),values['second.body']);
      await action('close').click();
    };
    await page.locator('#laGoHome').click();
    await openFromHome();
    assert.equal(await page.locator('#body').inputValue(),ordinary);
    await page.goto(pathToFileURL(process.argv[2]).href+'?new-window');
    assert.equal(await page.locator('#laRegionalDialog').count(),0);
    await openFromHome();
    await page.locator('#laGoHome').click();
    await page.locator('#documentRoot [data-lc-row^="x-"]').filter({hasText:item.name})
      .locator('[data-lc-action="open"]').first().click();
    await editor.waitFor({state:'visible'});
    assert.equal(await field('second.body').inputValue(),values['second.body']);
    await action('close').click();
    assert.deepEqual(downloads,[draft.suggestedFilename(),word.suggestedFilename()]);
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
    console.log('PASS regional desktop · built editor, template IDs, offline I/O, language and main draft isolation');
  } finally {
    await browser.close();
  }
}
check().catch(error=>{console.error(error);process.exitCode=1});
