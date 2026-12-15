'use strict';
// Run one offline case with playwright-core. Provide two local desktop HTML builds:
// node tests/layout/draft-handoff.cjs legacy.html candidate.html [--without-presets]
// Each build gets an empty browser profile. No application data or fixtures on disk.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFile} = require('node:fs/promises');
const {resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

const [legacy, candidate, flag] = process.argv.slice(2);
assert(legacy && candidate && (!flag || flag === '--without-presets'), 'Supply legacy.html candidate.html [--without-presets]');
const neutral = flag === '--without-presets';
const letter = '工作联系函', notice = '对外通知';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const bytes = url => Buffer.from(url.split(',')[1], 'base64');
const jsonFile = (name, buffer) => ({name, buffer, mimeType:'application/json'});
const get = page => page.evaluate(() => projectUI.active ? projectUI.get() : getDraft());

async function settled(page) {
  await page.waitForFunction(() => typeof projectUI !== 'undefined' && !pending && document.querySelector('#sheets .paper'));
  await page.evaluate(async () => {
    await songReady;
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
}

async function open(browser, name, events) {
  const page = await browser.newPage({offline:true, acceptDownloads:true, serviceWorkers:'block', viewport:{width:1440, height:960}});
  page.setDefaultTimeout(10000);
  page.on('request', r => { if (/^https?:/.test(r.url())) events.errors.push('Unexpected remote request'); });
  page.on('pageerror', e => events.errors.push(e.message));
  page.on('dialog', async d => {
    const cancel = events.cancel;
    events.cancel = false;
    events.prompts.push({text:d.message(), cancel});
    if (cancel) await d.dismiss(); else await d.accept();
  });
  await page.goto(pathToFileURL(resolve(name)).href);
  await settled(page);
  return page;
}

async function chooseNotice(page) {
  if (await page.isVisible('#railShow')) await page.click('#railShow');
  await page.locator('#quickTypes').getByRole('button',{name:notice,exact:true}).click();
  await page.waitForFunction(kind => projectUI.kind === kind, notice);
  await settled(page);
}

async function picture(page, seed) {
  const url = await page.evaluate(seed => {
    const c = document.createElement('canvas');
    c.width = seed ? 292 : 120;
    c.height = seed ? 190 : 36;
    const ctx = c.getContext('2d');
    if (seed) {
      const pixels = ctx.createImageData(c.width,c.height);
      for (let i=0; i<pixels.data.length; i++) {
        seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
        pixels.data[i] = i%4 === 3 ? 255 : seed >>> 24;
      }
      ctx.putImageData(pixels,0,0);
    } else {
      ctx.fillStyle = '#257fb6'; ctx.fillRect(0,0,c.width,c.height);
      ctx.fillStyle = '#f8c320'; ctx.fillRect(14,7,89,23);
    }
    return c.toDataURL('image/png');
  }, seed);
  return {name:'synthetic-'+seed+'.png',mimeType:'image/png',buffer:bytes(url)};
}

async function pick(page, button, files) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(button)]);
  await chooser.setFiles(files);
}

async function download(page, button) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
  assert.equal(await d.failure(),null);
  return readFile(await d.path());
}

async function importFile(page, file, kind) {
  const before = await page.evaluate(() => projectUI.stamp);
  await page.setInputFiles('#load',file);
  await page.waitForFunction(([stamp,kind]) => projectUI.stamp !== stamp && projectUI.kind === kind,[before,kind]);
  await settled(page);
}

async function oldNotice(page) {
  await chooseNotice(page);
  await page.fill('#topicName','合成乙区复核');
  await page.fill('#docTo','合成乙区收件组');
  await page.fill('#docBody','乙稿甲段保留二十七号记录。\n乙稿乙段核对图签。');
  await page.fill('#docIssuer','合成乙区服务组');
  await page.fill('#docDate','2026-08-19');
  await page.fill('[data-doc=closing]','合成结束乙。');
  if (!await page.locator('#projectOptions').evaluate(el=>el.open)) await page.click('#projectOptions summary');
  await page.uncheck('[data-doc=embed]');
  if (!await page.locator('#noticeBrand').evaluate(el=>el.open)) await page.click('#noticeBrand summary');
  await pick(page,'#upload-left',await picture(page,0));
  await page.waitForFunction(() => $('logo-left').value === 'custom' && !$('upload-left').disabled);
  const file = jsonFile('old.json',await download(page,'#save'));
  const d = JSON.parse(file.buffer);
  assert.equal(d.noticeLogos.right,'key');
  assert.ok(d.branding && d.noticeLogos.left.url && d.body && d.closing);
  return file;
}

function checkNotice(actual, old, label) {
  for (const field of ['title','body','to','date','issuer','closing','kind','showDate','branding']) {
    assert.equal(actual[field],old[field],label+' / '+field);
  }
  assert.equal(sha(bytes(actual.noticeLogos.left.url)),sha(bytes(old.noticeLogos.left.url)),label+' / custom logo');
  assert.equal(actual.noticeLogos.right,old.noticeLogos.right,label+' / preserve legacy preset choice in the portable draft');
}

async function checkPreview(page, old, label) {
  await settled(page);
  checkNotice(await get(page),old,label);
  const marks = await page.locator('#sheets .paper').first().locator('img.noticeMark').evaluateAll(async icons => {
    await Promise.all(icons.map(i=>i.decode()));
    return icons.filter(i=>i.naturalWidth && i.getBoundingClientRect().width).map(i=>i.src);
  });
  assert.equal(marks.length,neutral ? 1 : 2,label+' / visible header image count');
  assert.equal(sha(bytes(marks[0])),sha(bytes(old.noticeLogos.left.url)),label+' / left preview');
}

const waitSaved = page => page.waitForFunction(() => !pending && !photoDrafts.busy &&
  savedRevision === revision && !!photoDrafts.active('工作联系函'));
const urlSize = d => d.blocks.flatMap(b=>b.pics).reduce((n,p)=>n+p.url.length,0);
const groups = d => d.blocks.map(b=>({caption:b.caption,ids:b.pics.map(p=>sha(bytes(p.url)))}));

async function letterWithPictures(page) {
  await page.fill('#subject','合成甲稿四图');
  await page.fill('#to','合成甲区收件组');
  await page.fill('#body','甲稿正文固定。\n分组复核四图。');
  if (!await page.locator('#more').evaluate(e=>e.open)) await page.click('#more summary');
  await page.fill('#org','合成甲区工作组');
  await page.fill('#branch','合成分组');
  if (!await page.locator('#attachdetails').evaluate(e=>e.open)) await page.click('#attachdetails summary');
  const files = await Promise.all([11,27,55,73].map(seed=>picture(page,seed)));
  for (let i=0; i<2; i++) {
    await pick(page,'#addPic',files.slice(2*i,2*i+2));
    await page.waitForFunction(i=>!pending && getDraft().blocks[i]?.pics.length === 2,i);
    await page.locator('#materials [data-k=caption]').nth(i).fill(i ? '乙组图三图四' : '甲组图一图二');
  }
  await waitSaved(page);
  const d = await get(page);
  assert.deepEqual(groups(d).flatMap(g=>g.ids),files.map(f=>sha(f.buffer)));
  assert.deepEqual(groups(d).map(g=>g.caption),['甲组图一图二','乙组图三图四']);
  return d;
}

// Follow document -> section -> header -> actual embedded PNG. An unused media
// file, a fallback picture or a body drawing cannot satisfy the assertion.
async function checkWord(page, old) {
  const docx = await download(page,'#export');
  const details = await page.evaluate(async base64 => {
    const data = Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
    const pkg = await wordArchive.open(new File([data],'synthetic.docx'));
    const all=(n,t)=>[...n.getElementsByTagNameNS('*',t)];
    const ns='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const paragraphs=all(pkg.doc,'p').flatMap(p=>all(p,'*')
      .filter(el=>['br','t'].includes(el.localName))
      .map(el=>el.localName==='br'?'\n':el.textContent).join('').trim().split('\n')).filter(Boolean);
    const refs=all(pkg.doc,'headerReference');
    if (refs.length!==1) throw Error('Expected a single repeating header');
    const part=pkg.headers.get(refs[0].getAttributeNS(ns,'id'));
    const rels=pkg.xml('word/_rels/'+part.split('/').pop()+'.rels');
    const linked=[];
    for (const a of all(pkg.xml(part),'anchor')) {
      const id=all(a,'blip')[0].getAttributeNS(ns,'embed');
      const matches=all(rels,'Relationship').filter(r=>r.getAttribute('Id')===id);
      if (matches.length!==1 || matches[0].getAttribute('TargetMode')==='External') throw Error('Bad header relationship');
      const png=await pkg.resource('word/'+matches[0].getAttribute('Target'));
      const digest=await crypto.subtle.digest('SHA-256',png);
      linked.push({side:all(a,'align')[0].textContent,sha:[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('')});
    }
    return {paragraphs,linked};
  },docx.toString('base64'));
  const [y,m,d] = old.date.split('-').map(Number);
  assert.deepEqual(details.paragraphs,[old.title,old.to+'：',...old.body.split('\n'),old.closing,old.issuer,y+'年'+m+'月'+d+'日']);
  assert.deepEqual(details.linked.map(a=>a.side),neutral ? ['left'] : ['left','right']);
  assert.equal(details.linked[0].sha,sha(bytes(old.noticeLogos.left.url)),'Word header / custom logo');
}

async function test() {
  const browser=await chromium.launch({headless:true,executablePath:process.env.HEADLESS_SHELL || undefined});
  try {
    const events={prompts:[],cancel:false,errors:[]};
    const before=await open(browser,legacy,events);
    const original=await oldNotice(before);
    await before.close();
    const old=JSON.parse(original.buffer);
    const p=await open(browser,candidate,events);
    const a=await letterWithPictures(p);
    const c={...a,subject:'合成丙稿两图',body:'替换用丙稿。',blocks:[{...a.blocks[1],caption:'丙组暂代'}]};
    assert.ok([a,c].every(d=>urlSize(d)>384*1024),'Both letters must use large-draft storage');
    const other=jsonFile('other.json',Buffer.from(JSON.stringify(c)));
    await chooseNotice(p);
    const promptStart=events.prompts.length;
    await importFile(p,original,notice);
    await checkPreview(p,old,'open old draft');
    const messages=await p.locator('#flash:visible,#report:visible,#logoTip:visible,[role=alert]:visible').allTextContents();
    messages.push(...events.prompts.slice(promptStart).map(d=>d.text));
    const saved=jsonFile('portable.json',await download(p,'#save'));
    checkNotice(JSON.parse(saved.buffer),old,'save as');
    await p.reload();
    await checkPreview(p,old,'restart with hidden letter');

    events.cancel=true;
    const onCancel=p.waitForEvent('dialog');
    await p.setInputFiles('#load',other);
    await onCancel;
    await settled(p);
    assert.equal(events.prompts.at(-1).cancel,true);
    await checkPreview(p,old,'cancel replacement');
    await importFile(p,other,letter);
    await waitSaved(p);
    assert.deepEqual(groups(await get(p)),groups(c));
    await p.click('#shelfButton');
    const row=p.locator('#shelfList li').filter({hasText:a.subject});
    await row.getByRole('button',{name:'恢复',exact:true}).click();
    await p.waitForFunction(title=>!projectUI.active && getDraft().subject===title,a.subject);
    await waitSaved(p);
    const checkRecovery=async () => {
      const restored=await get(p);
      for (const f of ['subject','to','body','org','branch','date']) assert.equal(restored[f],a[f],f);
      assert.deepEqual(groups(restored),groups(a),'photo bytes, group order and captions');
    };
    await checkRecovery();
    await p.reload();
    await settled(p);
    await p.waitForFunction(()=>!projectUI.active && getDraft().blocks.length===2);
    await checkRecovery();
    await chooseNotice(p);
    await checkPreview(p,old,'return to notice');
    await importFile(p,saved,notice);
    await checkPreview(p,old,'reopen portable file');
    await checkWord(p,old);
    assert.deepEqual(events.errors,[]);
    console.log('Four image references, two captions, cancellation, recovery, notice fields and linked Word header verified.');
    if (neutral) {
      const warned=messages.some(t=>/页眉|标识|图案|logo/i.test(t) && /未.*(显示|载入|提供|包含|内置|随包)|不(含|再|可用|支持|显示)|缺少|无法|不可用|需.*(选择|上传)|已隐藏/.test(t));
      assert.ok(warned,'An unavailable legacy header preset must be disclosed when importing, before saving or exporting.');
    }
  } finally {
    await browser.close();
  }
}
test().catch(err=>{console.error(err);process.exitCode=1});
