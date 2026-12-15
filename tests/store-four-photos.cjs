// Only invoked by store-four-photos.py with a verified Store editor and synthetic fixture.
'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');
const [shell, html, expected, dest, mode] = process.argv.slice(2);
const conversionOnly = mode === 'conversion';
const prompts = [];
const file = name => path.join(dest, name);
const sha = b => createHash('sha256').update(b).digest('hex');
const url = pathToFileURL(html).href;
const issues = [];
let step = '', workers = 0;

async function start(browser) {
  const ctx = await browser.newContext({offline:true, serviceWorkers:'block', acceptDownloads:true,
    viewport:{width:1360,height:900}});
  const page = await ctx.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror', e => issues.push(e.message));
  page.on('websocket', () => issues.push('unexpected socket'));
  page.on('worker', () => ++workers);
  page.on('request', r => {
    if (r.url() !== url && !/^(?:data|blob):/.test(r.url())) issues.push('unexpected request');
  });
  page.on('dialog', async d => {
    if (step === 'convert' && d.type() === 'confirm' && d.message().startsWith('将按助手模板重排。'))
      return d.accept();
    // Only the original, pinned editor may prompt after a DOCX-to-form conversion.
    if (!conversionOnly && step === 'convert' && d.type() === 'confirm' &&
        d.message() === '未找到可嵌入的本机字体。此次仅保存字体名称，继续导出吗？' && !prompts.length) {
      prompts.push('no-local-fonts');
      return d.accept();
    }
    issues.push('unexpected dialog '+d.message().slice(0,60));
    await d.dismiss();
  });
  await page.goto(url);
  await page.waitForSelector('#sheets .paper');
  assert.deepEqual(await page.evaluate(async () => {
    await songReady;
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    if (!$('officeNews')?.hidden) $('dismissNews')?.click();
    if (letterGuide.active) letterGuide.close();
    const d = getDraft();
    return [document.documentElement.dataset.channel, projectUI.kind, d.org, d.branch, d.to,
      d.subject, d.embed, d.blocks.length, residentNotices.centers.length,
      $('sheets').querySelectorAll('img,svg,canvas,object').length];
  }), ['app-store','工作联系函','','','','',false,0,0,0]);
  return page;
}

async function download(page, selector, name) {
  const [item] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  assert.equal(await item.failure(), null);
  assert(item.suggestedFilename().endsWith(path.extname(name)));
  await item.saveAs(file(name));
  await page.evaluate(() => filing.flush());
}

async function preview(page, draft, asWord=false) {
  const root = asWord ? '#wordPaper' : '#sheets';
  await page.waitForFunction(([root, cap]) => document.querySelector(root).textContent.includes(cap),
    [root,draft.blocks[3].caption]);
  const images = page.locator(root+' img');
  assert.equal(await images.count(), 4, 'expected four preview photos, including offscreen pages');
  for (const img of await images.all()) {
    await img.evaluate(el => el.scrollIntoView({block:'center'}));
    await img.locator('xpath=self::*[@src]').waitFor({state:'visible'});
    await img.evaluate(el => el.decode());
  }
  const state = await page.evaluate(async ({root, specs, asWord}) => {
    const paper = document.querySelector(root);
    const all = [paper,...paper.querySelectorAll('*')];
    const bitmap = async img => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      ctx.drawImage(img,0,0);
      const bytes = ctx.getImageData(0,0,c.width,c.height).data;
      const key = await crypto.subtle.digest('SHA-256',bytes);
      return [...new Uint8Array(key)].map(n => n.toString(16).padStart(2,'0')).join('');
    };
    const hashes = [];
    for (const [n, img] of [...paper.querySelectorAll('img')].entries()) {
      const source = new Image();
      source.src = specs[n].pics[0].url;
      await source.decode();
      const caption = asWord ? img.closest('.wp')?.nextElementSibling : img.closest('.picblock')?.querySelector('.caption');
      if (!caption || caption.textContent !== specs[n].caption || !caption.getClientRects().length)
        throw Error('caption pair '+(n+1));
      if (!img.naturalWidth || img.naturalWidth !== source.naturalWidth || img.naturalHeight !== source.naturalHeight)
        throw Error('image dimensions '+(n+1));
      const actual = await bitmap(img);
      if (actual !== await bitmap(source)) throw Error('pixel mismatch '+(n+1));
      hashes.push(actual);
    }
    const cssMedia = all.some(el => ['', '::before', '::after'].some(part => {
      const s = getComputedStyle(el,part || null);
      return [s.backgroundImage,s.maskImage,s.content,s.listStyleImage].some(v => v?.includes('url('));
    }));
    return {pixels:hashes, extraVisuals:paper.querySelectorAll('svg,canvas,object,embed,video,iframe,.noImage').length,
      headerImages:paper.querySelectorAll('.headrule img,.wordHeader img,header img').length, cssMedia,
      text:paper.textContent, captions:specs.map(b => paper.textContent.split(b.caption).length-1)};
  }, {root, specs:draft.blocks, asWord});
  for (const value of [draft.subject,draft.body,draft.closing,draft.org,draft.branch,draft.to])
    assert(state.text.includes(value),'missing preview field');
  assert.deepEqual(state.captions,[1,1,1,1]);
  assert.equal(state.extraVisuals+state.headerImages,0);
  assert.equal(state.cssMedia,false);
  return state;
}

async function run() {
  assert.equal(path.basename(await fs.realpath(shell)), 'chrome-headless-shell');
  assert.equal(sha(await fs.readFile(html)),expected);
  const draft = JSON.parse(await fs.readFile(file('source.json'),'utf8'));
  const browser = await chromium.launch({headless:true,executablePath:shell,timeout:15000,
    args:['--disable-background-networking','--disable-component-update','--disable-extensions',
      '--password-store=basic','--use-mock-keychain']});
  const previews = {};
  let page;
  try {
    async function exportPair(name) {
      previews[name] = await preview(page,draft);
      await download(page,'#save',name+'.json');
      await download(page,'#export',name+'.docx');
    }
    if (!conversionOnly) {
      step = 'new';
      page = await start(browser);
      await page.evaluate(fields => {
        for (const k of ids) if (typeof fields[k] === 'string') $(k).value = fields[k];
        $('attachdetails').open = true;
        $('subject').dispatchEvent(new Event('input',{bubbles:true}));
      },draft);
      for (let i=0;i<4;i++) {
        const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.click('#addPic')]);
        await picker.setFiles(file('0'+(i+1)+'.png'));
        await page.waitForFunction(n => !pending && blocks[n]?.pics.length === 1, i);
        await page.locator('#materials [data-k=caption]').nth(i).fill(draft.blocks[i].caption);
      }
      await exportPair('new');
      await page.context().close();

      step = 'import';
      page = await start(browser);
      await page.setInputFiles('#load',file('source.json'));
      await exportPair('import');
      step = 'resume';
      await page.waitForFunction(() => savedRevision === revision && revision > 0);
      await page.reload();
      previews.resume = await preview(page,draft);
      await page.context().close();

      step = 'reopen';
      page = await start(browser);
      await page.setInputFiles('#load',file('import.json'));
      await exportPair('reopen');
      await page.context().close();
    }
    step = 'word';
    page = await start(browser);
    await page.setInputFiles('#pickWord',file('reopen.docx'));
    await page.waitForFunction(() => document.body.classList.contains('reading') && !wordSession.busy);
    if (conversionOnly) {
      const flags = await page.evaluate(() => [
        wordLetter.parseText('合成正文',false).embed,
        wordLetter.parseText('# 合成主题\n合成正文',true).embed,
        letterTools.validateDraft({...getDraft(),embed:true}).embed
      ]);
      assert.deepEqual(flags,[false,false,true],'text import defaults or saved preference changed');
    }
    if (!conversionOnly) {
      previews.word = await preview(page,draft,true);
      await download(page,'#saveWord','copy.docx');
    }
    step = 'convert';
    await page.locator('#toForm').evaluate(el => el.click());
    await page.waitForFunction(() => !document.body.classList.contains('reading') && !wordSession.busy);
    if (conversionOnly) assert.equal(await page.isChecked('#embed'),false,'unexpected font embedding');
    await exportPair(conversionOnly?'patched':'convert');
    await page.context().close();
    assert.deepEqual(issues,[]);
    return {previews,engine:browser.version(),contexts:conversionOnly?1:4,workers,prompts,externalRequests:0};
  } catch(e) {
    const status = page && !page.isClosed() ? await page.evaluate(() =>
      ['state','flash','report'].map(id => document.getElementById(id)?.textContent.slice(0,100))).catch(() => []) : [];
    console.error('step',step,issues,status);
    throw e;
  } finally {await browser.close()}
}

run().then(r => process.stdout.write(JSON.stringify(r)+'\n'))
  .catch(e => {console.error(e.stack?.slice(0,1500));process.exitCode=1});
