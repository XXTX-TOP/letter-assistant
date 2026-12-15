'use strict';
// A single offline interaction at a time. No live office host or desktop browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');
const {cases,review} = require('./cases');

async function main(file,name) {
  const executablePath = process.env.LA_HEADLESS_SHELL;
  assert.match(path.basename(executablePath || ''), /^(chrome-headless-shell|headless_shell)(?:\.exe)?$/u);
  assert.ok(Object.prototype.hasOwnProperty.call(cases,name) && fs.statSync(file).isFile());
  const target = pathToFileURL(path.resolve(file)).href;
  const browser = await chromium.launch({executablePath,headless:true,args:['--disable-background-networking']});
  try {
    const page = await browser.newPage({offline:true,acceptDownloads:false,serviceWorkers:'block',
      viewport:{width:1080,height:846},colorScheme:'dark'});
    page.setDefaultTimeout(4000);
    const problems=[];
    page.on('pageerror',error=>problems.push(error.message));
    page.on('console',log=>{if(log.type()==='error') problems.push(log.text());});
    page.on('request',request=>{if(request.url()!==target) problems.push('unexpected URL');});
    await page.goto(target);
    const button=page.locator('button[data-case="'+name+'"]');
    await button.click();
    const details=page.locator('#inspect summary');
    await details.click();
    async function read(variant) {
      const result=JSON.parse(await page.locator('#json').innerText());
      assert.deepEqual(result,review(name,variant).result);
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('#toggle').getAttribute('aria-pressed'),String(variant));
      assert.equal(await page.locator('#issues .rowtitle').count(),result.issues.length);
      assert.equal(await page.locator('html').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
      assert.deepEqual(problems,[]);
      return result;
    }
    const before=await read(false);
    await page.locator('#toggle').click();
    const changed=await read(true);
    assert.equal(await page.locator('#file').isVisible(),false);
    await page.locator('#toggle').click();
    assert.deepEqual(await read(false),before);
    console.log(JSON.stringify({case:name,revision:'offline',source:before.evidence.source,
      issues:before.counts,simulation:changed.counts,restored:true,externalRequests:0}));
  } finally {
    await browser.close();
  }
}

main(process.argv[2],process.argv[3]).catch(e=>{console.error(e.message);process.exitCode=1;});
