'use strict';
// One disposable offline editor, one synthetic letter. Never launch an app,
// access a regular browser profile, open a picker, or capture a screenshot.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

async function run() {
  const [shell, html, digest] = process.argv.slice(2);
  assert(['chrome-headless-shell', 'headless_shell'].includes(path.basename(await fs.realpath(shell))));
  assert.equal(path.basename(html), 'LetterAssistant.html');
  assert.equal(crypto.createHash('sha256').update(await fs.readFile(html)).digest('hex'), digest);
  const browser = await chromium.launch({headless: true, executablePath: shell, timeout: 15000,
    args: ['--disable-background-networking', '--disable-component-update', '--disable-extensions',
           '--password-store=basic', '--use-mock-keychain']});
  try {
    const ctx = await browser.newContext({offline:true, acceptDownloads:true, serviceWorkers:'block',
      viewport:{width:1360,height:900}});
    const page = await ctx.newPage();
    page.setDefaultTimeout(8500);
    const issues = [];
    const url = pathToFileURL(html).href;
    page.on('pageerror', err => issues.push(err.message));
    page.on('dialog', dialog => {issues.push('unexpected dialog'); return dialog.dismiss()});
    page.on('websocket', () => issues.push('unexpected socket'));
    page.on('request', req => {
      if (!req.url().startsWith('data:') && !req.url().startsWith('blob:') && req.url() !== url)
        issues.push('unexpected request to '+new URL(req.url()).protocol);
    });
    await page.goto(url);
    await page.waitForSelector('#sheets .paper');
    const initial = await page.evaluate(async () => {
      await songReady;
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      if (!$('officeNews')?.hidden) $('dismissNews')?.click();
      if (letterGuide.active) letterGuide.close();
      const d = getDraft();
      return [document.documentElement.dataset.channel, projectUI.kind, d.org, d.branch, d.to,
        d.subject, d.body, d.embed, residentNotices.centers.length,
        document.querySelectorAll('#sheets img[src]').length, !!$('peerButton')];
    });
    assert.deepEqual(initial, ['app-store', '工作联系函', '', '', '', '', '', false, 0, 0, false]);
    const fields = {
      org:'合成资料服务中心', branch:'样例工作组', to:'模拟设施维护组',
      stem:'CS/GC', seq:'018', date:'2026-06-18', signDate:'2026-06-18',
      subject:'关于核对公共区域照明的函',
      body:'请核对北侧通道的照明情况。\n请将复查结果记录在合成样表中。', closing:'特此函达。'
    };
    await page.evaluate(values => {
      for (const [id, value] of Object.entries(values)) $(id).value = value;
      changed(); remember();
    }, fields);
    await page.waitForFunction(s => $('sheets').textContent.includes(s), fields.subject);
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
    assert.equal(await download.failure(), null);
    assert.match(download.suggestedFilename(), /\.docx$/i);
    const buffer = await fs.readFile(await download.path());
    const file = {name:'离线合成函件.docx', buffer,
      mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
    await page.evaluate(async () => {
      await filing.flush();
      const input = document.createElement('input');
      input.type = 'file'; input.hidden = true; input.id = 'checkOutput';
      document.body.append(input);
    });
    await page.setInputFiles('#checkOutput', file);
    const actual = await page.evaluate(async keys => {
      const model = await wordSource.open($('checkOutput').files[0]);
      try {
        if (wordSource.identify(model) !== '工作联系函') throw Error('Unrecognized letter');
        if (model.pkg.paths.some(s => /^word\/(media|fonts)\//.test(s))) throw Error('Unexpected attachment');
        const values = await wordLetter.convert(model);
        return Object.fromEntries(keys.map(k => [k, values[k]]));
      } finally {wordLetter.release(model)}
    }, Object.keys(fields));
    assert.deepEqual(actual, fields);
    await page.setInputFiles('#pickWord', file);
    await page.waitForFunction(() => document.body.classList.contains('reading') &&
      !$('wordPanel').hidden && !wordSession.busy);
    assert.equal(await page.textContent('#sourceName'), file.name);
    const content = await page.textContent('#wordPaper');
    for (const s of [fields.subject,...fields.body.split('\n'), fields.closing]) assert(content.includes(s));
    await page.locator('#backDraft').evaluate(button => button.click());
    await page.waitForFunction(() => !document.body.classList.contains('reading') && $('wordPanel').hidden);
    const original = await page.evaluate(keys => Object.fromEntries(keys.map(k => [k,$(k).value])),Object.keys(fields));
    assert.deepEqual(original, fields);
    assert.deepEqual(issues, []);
    await ctx.close();
    return {engine:'chromium-headless-shell', version:browser.version(), freshLocalProfile:true,
      letterRoundTrip:true, fieldsCompared:Object.keys(fields).length, originalDraftPreserved:true,
      bytes:buffer.length, mediaAndFontFiles:0, externalRequests:0};
  } finally {await browser.close()}
}

run().then(report => process.stdout.write(JSON.stringify(report)+'\n'))
  .catch(error => {console.error(error.message);process.exitCode=1});
