'use strict';
// A new offline profile, one synthetic letter, no Word or PDF host.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {createHash} = require('node:crypto');
const {chromium} = require('playwright-core');

async function main() {
  const file = path.resolve(process.argv[2], 'LetterAssistant-1.6.12-rc.1-Offline.html');
  const hash = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  assert.equal(hash, '48e0f3e0005b4b5201b54c7ffe2ff79657b9fc5c421b6c6f33a1d01c99bc20d2');
  const bin = fs.realpathSync(process.env.LA_HEADLESS_SHELL);
  if (process.env.GITHUB_ACTIONS !== 'true') assert.match(path.basename(bin), /^chrome-headless-shell$/);
  const browser = await chromium.launch({executablePath:bin, headless:true,
    args:['--disable-background-networking','--disable-component-update','--no-first-run']});
  try {
    const url = pathToFileURL(file).href;
    const errors = [];
    const page = await browser.newPage({offline:true, acceptDownloads:false,
      serviceWorkers:'block', viewport:{width:1460, height:980}, locale:'zh-CN'});
    page.setDefaultTimeout(10000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => {errors.push(d.type()); return d.dismiss()});
    page.on('download', d => {errors.push('download'); return d.cancel()});
    await page.route('**/*', r => {
      const u = r.request().url();
      if (u===url || /^(data|blob):/.test(u)) return r.continue();
      errors.push('unexpected request');
      return r.abort();
    });
    const old = ['letter.word.subset.1','letter.notice.version','letter.notice.fonts'];
    await page.addInitScript(keys => keys.forEach(k => localStorage.setItem(k,'unchanged')), old);
    await page.goto(url);
    async function load(button, name) {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'),page.locator(button).click()]);
      await chooser.setFiles(path.join(__dirname, name));
    }
    const draft = require('./demo.json'), report = require('./fixture.json');
    assert.equal(report.synthetic, true);
    assert.equal(report.pages[0].lines.length, 10);
    assert.equal(report.pages[0].lines[5].fonts.length, 2);
    await load('#open','demo.json');
    const paper = page.locator('#sheets .paper');
    await paper.locator('.subject').filter({hasText:draft.subject}).waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    });
    const before = await paper.textContent();
    const norm = s => s.normalize('NFC').replace(/\s+/g,'');
    assert.equal(await paper.count(),1);
    assert.equal(norm(before),norm(report.pages[0].text));
    await page.locator('#layoutProofButton').click();
    await page.locator('#layoutLab[open]').waitFor();
    await load('#proofJson','fixture.json');
    await page.locator('#layoutProofButton[data-state="warn"]').waitFor();
    const state = await page.locator('#proofState').innerText();
    const warnings = await page.locator('#proofResult li').allTextContents();
    assert.match(state,/逐页文字相符/);
    assert.match(state,/请看第 1 页/);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0],/1 行混用.*PingFangSC-Regular.*核实/);
    assert.doesNotMatch(warnings[0],/缺字|𠮷|U\+20BB7|已替换/);
    assert.equal(await page.locator('#body').inputValue(),draft.body);
    assert.equal(await paper.textContent(),before);
    assert.deepEqual(await page.evaluate(keys => keys.map(k => localStorage.getItem(k)),old),
      old.map(() => 'unchanged'));
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({hash,engine:browser.version(),synthetic:true,hostWord:false,
      page:1,lines:10,mixedInputLine:6,warnings,unchangedPreferences:old.length,errors}));
  } finally {await browser.close()}
}
main().catch(e => {console.error(e);process.exitCode=1});
