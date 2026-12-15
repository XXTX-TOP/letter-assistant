// A single, explicitly selected public UI check. Does not run host software.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

async function inspect(folder, variant, sample) {
  const executablePath = process.env.LA_HEADLESS_SHELL;
  assert.match(path.basename(executablePath || ''), /^(?:chrome-headless-shell|headless_shell)(?:\.exe)?$/);
  assert.ok(['tag','candidate','proposal'].includes(variant));
  assert.ok(['one','four','swapped','repeat'].includes(sample));
  const base = pathToFileURL(path.resolve(folder) + path.sep).href;
  const browser = await chromium.launch({headless:true, executablePath, args:['--disable-background-networking']});
  try {
    const page = await browser.newPage({offline:true, serviceWorkers:'block', viewport:{width:840,height:810}});
    const issues = [];
    page.setDefaultTimeout(12000);
    await page.route('**/*', route => {
      if (route.request().url().startsWith(base)) return route.continue();
      issues.push('external request');
      return route.abort();
    });
    page.on('pageerror', err => issues.push(err.message.slice(0,140)));
    page.on('console', message => {
      if (message.type() === 'error') issues.push(message.text().slice(0,140));
    });
    await page.goto(new URL('离线核对.html',base).href);
    await page.selectOption('#version',variant);
    await page.selectOption('#case',sample);
    assert.equal(await page.getAttribute('#state','data-result'),'idle');
    await page.click('#run');
    await page.waitForSelector('#state:is([data-result="pass"],[data-result="fail"])');
    const status = await page.innerText('#state');
    const changes = (await page.innerText('#rows')).split('\n').filter(Boolean);
    const normal = sample === 'one' || sample === 'four';
    assert.equal(await page.isVisible('#proof'),normal);
    assert.equal(await page.isVisible('#negative'),!normal);
    assert.deepEqual(issues, []);
    assert.equal(await page.getAttribute('#state','data-result'),'pass',status+' '+changes.join(' '));
    assert.equal(changes.length, sample === 'swapped' ? 8 : 2);
    if (normal) {
      assert.equal(changes[0],sample === 'one' ? '第 21 段' : '第 30 段');
      await page.waitForSelector('#proof mark:not([hidden])');
      assert.equal(await page.locator('#proof mark:not([hidden])').count(),2);
      if (sample === 'four') {
        await page.selectOption('#page','1');
        await page.waitForFunction(() => [...document.images].every(i=>i.complete && i.naturalWidth>0));
        assert.match(await page.innerText('#pageNote'),/本页前后像素一致/);
        assert.equal(await page.locator('#proof mark:not([hidden])').count(),0);
      }
    }
    assert.equal(await page.locator('iframe').count(),0);
    await page.selectOption('#case',normal?'repeat':'one');
    assert.equal(await page.getAttribute('#state','data-result'),'idle');
    assert.equal(await page.textContent('#rows'),'');
    assert.equal(await page.textContent('#raw'),'');
    assert.deepEqual(issues, []);
    console.log(JSON.stringify({variant,sample,status,changes,externalRequests:0,staleResults:0}));
  } finally {
    await browser.close();
  }
}
inspect(...process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1});
