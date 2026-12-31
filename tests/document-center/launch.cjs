// Hosted smoke test of the built, unmodified offline document centre.
'use strict';
require('../hosted-only.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

const url = pathToFileURL(path.resolve(process.argv[2])).href;
const project = '示范园区';
const subject = '关于示范园区设备复查的函';
const recipient = '示范园区设备服务组';
const body = '请复查配电室 A-01 柜。\n\n请保留标记 <甲> & 🧰，更新设备台账';
const daily = '户内整改日报';
const letterKey = 'bfwy.letter.draft.1';
const dailyKey = 'bfwy.project.document.1.' + daily;

async function exercise(page, fileCopy) {
  const panel = page.locator('#documentRoot .la-center');
  const rows = panel.locator('[data-lc-row]');
  const recoveries = panel.locator('[data-lc-row^="r-"]');
  const letter = recoveries.filter({hasText:subject});
  const report = recoveries.filter({has:page.locator('.lc-projectName',{hasText:project})});
  const action = name => panel.locator('[data-lc-action="'+name+'"]');
  const input = name => panel.locator('[data-lc-input="'+name+'"]');
  const tab = name => panel.locator('[data-lc-tab="'+name+'"]').click();
  const idle = () => page.locator('#documentRoot .la-center[aria-busy="false"]').waitFor();
  const state = () => page.evaluate(() => window.letterDocumentCenter.state());
  const star = letter.locator('[data-lc-action="favorite"]');
  const drafts = () => page.evaluate(keys => keys.map(k => localStorage.getItem(k)), [letterKey,dailyKey]);

  async function cold() {
    await idle();
    assert.equal(new URL(page.url()).hash, '');
    assert.deepEqual(await state(),{home:true,loaded:false,active:false});
    assert.deepEqual(await page.evaluate(()=>[
      !!document.getElementById('laEditorFonts')?.content.getElementById('officeBaseFonts'),
      !!document.getElementById('officeBaseFonts'),
      Array.from(document.fonts).filter(face=>/Letter (Fang|Song)/.test(face.family)).length
    ]),[true,false,0]);
    assert.equal(await action('resume').isVisible(),false);
    assert.equal(await page.locator('#entry,#subject,#body,#laGoHome').count(),0);
    assert.deepEqual(await page.evaluate(() => [
      typeof globalThis.letterCompletion, typeof globalThis.letterSemanticCompletion,
      typeof globalThis.projectUI, typeof globalThis.getDraft
    ]),['undefined','undefined','undefined','undefined']);
  }
  async function pristine() {
    await cold();
    assert.equal(await rows.count(),0);
    const stored = await page.evaluate(async () => ({
      keys:Object.keys(localStorage).filter(k => k === 'bfwy.letter.draft.1' ||
        k === 'bfwy.draft.recent.1' || k.startsWith('bfwy.project.document.1.')),
      photos:(await indexedDB.databases()).some(d => d.name === 'bfwy.photo-drafts.1')
    }));
    assert.deepEqual(stored,{keys:[],photos:false});
  }
  async function cancelNew() {
    await action('new').click();
    const dialog = panel.locator('dialog[open][data-lc-dialog="templates"]');
    await dialog.locator('[data-lc-template=""]').waitFor();
    await dialog.locator('[data-lc-action="cancel"]').click();
    await dialog.waitFor({state:'hidden'});
    assert.ok(await action('new').evaluate(el => el === document.activeElement));
  }
  async function editing(selector) {
    assert.deepEqual(await page.evaluate(()=>[
      !!document.getElementById('laEditorFonts'),document.querySelectorAll('#officeBaseFonts').length,
      Array.from(document.fonts).filter(face=>/Letter (Fang|Song)/.test(face.family)).length
    ]),[false,1,2]);
    await page.locator(selector).waitFor();
    assert.deepEqual(await state(),{home:false,loaded:true,active:true});
    assert.equal(await panel.isVisible(),false);
    assert.equal(await page.locator(selector).evaluate(el => !!el.closest('[inert]')),false);
  }
  async function home(selector) {
    await page.locator('#laGoHome').click();
    await idle();
    assert.deepEqual(await state(),{home:true,loaded:true,active:true});
    assert.ok(await action('resume').isVisible());
    assert.ok(await page.locator(selector).evaluate(el => !!el.closest('[inert]')));
    await tab('recent');
  }
  async function verifyLetter() {
    await editing('#body');
    assert.equal(await page.inputValue('#subject'),subject);
    assert.equal(await page.inputValue('#to'),recipient);
    assert.equal(await page.inputValue('#body'),body);
  }

  await page.goto(url);
  await pristine();
  assert.ok(await action('pick').isVisible());
  if (fileCopy) {
    // A separate empty browser profile prevents an unintended replacement
    // prompt. Use the actual file picker and a copy of the first auto-save.
    const choose = async button => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'),button.click()]);
      return chooser;
    };
    const name = '示范园区联系函.草稿.json';
    const chooser = await choose(action('pick'));
    await chooser.setFiles({name,mimeType:'application/json',buffer:Buffer.from(fileCopy,'utf8')});
    await verifyLetter();
    await home('#body');
    await tab('all');
    const file = panel.locator('[data-lc-row^="x-"]').filter({hasText:name});
    await file.locator('[data-lc-action="open"]').waitFor();
    const id = await file.getAttribute('data-lc-row');
    assert.equal(await file.locator('.lc-unavailable').isVisible(),false);

    // Reload drops the session-scoped File. Cancelling a re-selection must
    // leave the inaccessible reference in place without starting an editor.
    await page.reload();
    await cold();
    await tab('all');
    const snapshot = await drafts();
    assert.equal(await file.getAttribute('data-lc-row'),id);
    assert.ok(await file.locator('.lc-unavailable').isVisible());
    assert.equal(await file.locator('[data-lc-action="open"]').count(),0);
    const retry = await choose(file.locator('[data-lc-action="relocate"]'));
    await retry.setFiles([]);
    await cold();
    assert.equal(await file.getAttribute('data-lc-row'),id);
    assert.deepEqual(await drafts(),snapshot);
    console.log('Real offline file selection, expired reference and cancelled re-selection passed.');
    return;
  }

  await cancelNew();
  await pristine();

  await action('new').click();
  await panel.locator('dialog[open] [data-lc-template=""]').click();
  await editing('#body');
  assert.equal(await page.inputValue('#body'),'');
  await page.fill('#subject',subject);
  await page.fill('#to',recipient);
  await page.fill('#body',body.slice(0,-1));
  await page.locator('#body').press('Control+End');
  await page.keyboard.insertText('账');
  // Observe a real automatic save before navigation can flush the working draft.
  await page.waitForFunction(({key,subject,recipient,body}) => {
    const d = JSON.parse(localStorage.getItem(key));
    return d?.subject === subject && d.to === recipient && d.body === body;
  },{key:letterKey,subject,recipient,body});
  await home('#body');
  await letter.waitFor();
  const letterId = await letter.getAttribute('data-lc-row');
  assert.equal(await rows.first().getAttribute('data-lc-row'),letterId);
  await cancelNew();
  assert.deepEqual(await state(),{home:true,loaded:true,active:true});
  const cover=letter.locator('canvas.lc-image');
  await cover.waitFor({state:'visible'});
  const tile=await cover.elementHandle();
  assert.ok(await tile.evaluate(c=>c.width>0&&c.height>0&&c.getAttribute('aria-hidden')==='true'));
  await action('resume').click();
  await verifyLetter();
  assert.deepEqual(await tile.evaluate(c=>[c.isConnected,c.width,c.height]),[false,0,0]);
  await tile.dispose();
  await home('#body');

  // A real click on the same card must preserve the live editor. The
  // outer dialog guard rejects the destructive replacement prompt.
  const writer=await page.evaluateHandle(()=>letterIdentity);
  await letter.locator('[data-lc-action="open"]').click();
  await verifyLetter();
  assert.ok(await page.evaluate(prior=>prior===letterIdentity,writer));
  await writer.dispose();
  await home('#body');

  await star.click();
  await idle();
  assert.equal(await star.getAttribute('aria-pressed'),'true');
  await tab('favorites');
  assert.equal(await rows.count(),1);
  assert.equal(await letter.getAttribute('data-lc-row'),letterId);
  await input('search').fill('没有此条文稿');
  assert.equal(await rows.count(),0);
  await input('search').fill('设备复查');
  assert.equal(await letter.count(),1);
  await input('search').fill('');
  await page.reload();
  await cold();
  assert.equal(await star.getAttribute('aria-pressed'),'true');
  console.log('Cold centre, cancelled creation, automatic save, resume and favourite persisted.');

  // A second kind gets a separate slot. A fresh session has no active editor.
  await action('new').click();
  await input('searchTemplates').fill(daily);
  await panel.locator('dialog[open] [data-lc-template="'+daily+'"]').click();
  await editing('[data-daily=project]');
  await page.fill('[data-daily=project]',project);
  await page.fill('[data-daily=total]','17');
  await page.fill('[data-daily=closed]','9');
  await page.waitForFunction(({key,project,daily}) => {
    const d = JSON.parse(localStorage.getItem(key));
    return d?.kind === daily && d.daily?.project === project &&
      String(d.daily.total) === '17' && String(d.daily.closed) === '9';
  },{key:dailyKey,project,daily});
  assert.equal(await page.textContent('#dailyOpen'),'8');
  await home('[data-daily=project]');
  await report.waitFor();
  const reportId = await report.getAttribute('data-lc-row');
  assert.notEqual(reportId,letterId);
  const stamp=await page.evaluate(()=>projectUI.stamp);
  await report.locator('[data-lc-action="open"]').click();
  await editing('[data-daily=project]');
  assert.equal(await page.evaluate(()=>projectUI.stamp),stamp);
  assert.equal(await page.textContent('#dailyOpen'),'8');
  await home('[data-daily=project]');
  assert.equal(await rows.first().getAttribute('data-lc-row'),reportId);
  assert.equal(await letter.getAttribute('data-lc-row'),letterId);
  await action('filters').click();
  await input('project').selectOption(project);
  assert.equal(await letter.count(),0);
  await input('kind').selectOption(daily);
  await input('format').selectOption('json');
  await input('date').selectOption('week');
  assert.equal(await report.count(),1);
  await action('reset').click();
  assert.equal(await letter.count(),1);
  for (const mode of ['list','grid']) {
    await action(mode).click();
    assert.equal(await panel.locator('.lc-items').getAttribute('data-layout'),mode);
    assert.equal(await star.getAttribute('aria-pressed'),'true');
    assert.equal(await rows.first().getAttribute('data-lc-row'),reportId);
  }

  await page.reload();
  await cold();
  await tab('history');
  assert.equal(await rows.first().getAttribute('data-lc-row'),reportId);
  assert.equal(await letter.getAttribute('data-lc-row'),letterId);
  await letter.locator('[data-lc-action="open"]').click();
  await verifyLetter();
  await home('#body');
  assert.equal(await rows.first().getAttribute('data-lc-row'),letterId);
  assert.equal(await report.getAttribute('data-lc-row'),reportId);
  console.log('Second template, recent order, filters, layouts and exact draft reopening passed.');

  // Keep the editor unloaded through both confirmation paths and the next reload.
  await page.reload();
  await cold();
  await tab('history');
  const before = await drafts();
  assert.equal(JSON.parse(before[0]).body,body);
  assert.equal(JSON.parse(before[1]).daily.project,project);
  const history = await rows.evaluateAll(nodes => nodes.map(n => n.dataset.lcRow));
  assert.ok(history.includes(letterId) && history.includes(reportId));
  await action('clearHistory').click();
  const dialog = panel.locator('dialog[open][data-lc-dialog="clear"]');
  await dialog.locator('[data-lc-action="cancel"]').click();
  assert.deepEqual(await rows.evaluateAll(nodes => nodes.map(n => n.dataset.lcRow)),history);
  await action('clearHistory').click();
  await dialog.locator('[data-lc-action="clear"]').click();
  await idle();
  assert.equal(await rows.count(),0);
  await page.reload();
  await cold();
  assert.equal(await rows.count(),0);
  await tab('history');
  assert.equal(await rows.count(),0);
  await tab('favorites');
  assert.equal(await star.getAttribute('aria-pressed'),'true');
  assert.equal(await letter.getAttribute('data-lc-row'),letterId);
  await tab('all');
  assert.equal(await report.getAttribute('data-lc-row'),reportId);
  assert.deepEqual(await drafts(),before);

  console.log('Clear cancelled and confirmed, both drafts and favourite retained.');
  return before[0];
}

async function favoriteLineage(p) {
  await p.goto(url);
  const atHome=()=>p.locator('[data-lc-action=new]:enabled').waitFor();
  const star=()=>p.locator('[data-lc-row^="r-"] [data-lc-action=favorite]');
  await atHome();
  await p.locator('[data-lc-action=new]').click();
  await p.locator('[data-lc-template=""]').click();
  await p.locator('#subject').fill('灯具维保（合成）');
  await p.locator('#body').fill('请复查照明设施。');
  await p.locator('#laGoHome').click();await atHome();
  assert.equal(await star().count(),1);
  await star().click();
  await p.locator('[data-lc-action=favorite][aria-pressed=true]').first().waitFor();
  await p.locator('[data-lc-action=resume]').click();
  await p.locator('#body').fill('请复查照明设施和开关。');
  await p.locator('#laGoHome').click();await atHome();
  assert.equal(await star().getAttribute('aria-pressed'),'true');
  await p.reload();await atHome();
  assert.equal(await star().getAttribute('aria-pressed'),'true');
  await p.locator('[data-lc-row^="r-"] [data-lc-action=open]').first().click();
  await p.locator('#body').waitFor();
  assert.equal(await p.locator('#body').inputValue(),'请复查照明设施和开关。');
  await p.locator('#body').fill('已复查开关，待复查照明设施。');
  await p.locator('#laGoHome').click();await atHome();
  assert.equal(await star().getAttribute('aria-pressed'),'true');
  await p.reload();await atHome();
  await p.locator('[data-lc-action=new]').click();await p.locator('[data-lc-template=""]').click();
  await p.locator('#subject').fill('灯具维保（合成）');
  await p.locator('#body').fill('此件是不同文稿。');
  await p.locator('#laGoHome').click();await atHome();
  await p.locator('[data-lc-tab=all]').click();
  assert.equal(await star().getAttribute('aria-pressed'),'false');
  console.log('An edited and reopened draft kept its star. A separate, identically named draft did not inherit it.');
}

async function isolated(browser,fileCopy,check=exercise) {
  const page = await browser.newPage({
    offline:true,serviceWorkers:'block',acceptDownloads:false,locale:'zh-CN',viewport:{width:1440,height:960}
  });
  try {
    const failures = [];
    page.on('pageerror',e => failures.push(e.message));
    page.on('request',request => { if (/^https?:/.test(request.url())) failures.push('HTTP request'); });
    page.on('websocket',() => failures.push('WebSocket'));
    page.on('download',() => failures.push('Unexpected download'));
    page.on('dialog',async dialog => {
      failures.push('Unexpected dialog: '+dialog.message());
      await dialog.dismiss();
    });
    page.setDefaultTimeout(10000);
    const draft = await check(page,fileCopy);
    assert.deepEqual(failures,[]);
    return draft;
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({channel:process.argv[3] || 'chrome',headless:true});
  try {
    const draft = await isolated(browser);
    assert.ok(draft);
    await isolated(browser,draft);
    await isolated(browser,null,favoriteLineage);
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error);process.exitCode=1;});
