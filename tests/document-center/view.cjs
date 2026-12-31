'use strict';
// One entirely local, synthetic page. No application, user storage or real
// documents are opened, and neither picker nor editor actions are performed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');
const read = name => fs.readFileSync(path.join(__dirname,'../../src',name),'utf8');
const headerCSS = read('header.html').split('<style>')[1].split('</style>')[0]
 .replace('%%WORKSPACE_CSS%%',read('workspace.css')).replace(/%%[A-Z_]+%%/g,'');
const pageHTML = '<!doctype html><html lang="zh-CN" data-theme="light"><head><meta charset="utf-8">' +
 '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:">' +
 '<style>' + headerCSS + '\n' + read('document-center/style.css') + '</style></head>' +
 '<body><textarea id="original" hidden>原稿 💡</textarea><div id="centre"></div><script>\n' +
 read('document-center/strings.js') + '\n' + read('document-center/view.js') + '</script></body></html>';

async function run(page) {
 const errors = [];
 page.on('pageerror',e => errors.push(e.message));
 page.on('request',r => { if (/^https?:/.test(r.url())) errors.push('external request'); });
 page.setDefaultTimeout(2900);
 await page.setContent(pageHTML);
 await page.evaluate(() => {
  const today = Date.now();
  document.getElementById('original').setSelectionRange(1,2);
  const templates = [
   {id:'原文A',label:'对外通知',group:'通知与提示'},
   {id:'原文B',label:'工作联系函',group:'工程与报事'},
   {id:'原文C',label:'会議紀要',group:'会议记录'},
   {id:'原文D',label:'计划书',group:'办公文件'}
  ];
  const test = window.test = {
   actions:[],calls:[],stops:[],decodes:[],shortcuts:0,
   state:{ui:'zh-Hans-CN',rows:[],templates,active:false,busy:false,notice:''},
   update(patch) { this.state={...this.state,...patch};this.view.update(this.state); }
  };
  const row = (id,title,kind,project,format,age,extra={}) => Object.freeze({
   id,title,kind,project,format,modified:today-86400000*(age+1),accessed:today-86400000*age,
   favorite:false,missing:false,version:'v1',...extra
  });
  test.rows = Object.freeze([
   row('now','关于照明维护的工作联系函','工作联系函','示范项目','docx',0,{favorite:true}),
   row('delay','巡检计划','通知','示范项目','pdf',3),
   row('foreign','Aviso de manutenção','Aviso','Jardim','json',4,{accessOrigin:'saved',source:'shelf',pinned:true}),
   row('lost','巡检计划','报告','北区','ofd',40,{missing:true}),
   row('unsafe','<svg onload=alert()>'+'非常长的标题'.repeat(18),'通知','长项目名'.repeat(12),'json',45),
   ...Array.from({length:8},(_,i) => row('id'+i,'例稿 '+(i+1),'通知','示范项目','json',46+i)),
   row('undated','无时间记录的例稿','报告','','json',0,{accessed:0,modified:0,source:'recovery'})
  ]);
  test.view = mountLetterCenter(document.getElementById('centre'),{
   action(name,id) { test.actions.push([name,id ?? null]); },
   thumbnail(item,signal) {
    test.calls.push(item.id);
    signal.addEventListener('abort',() => test.stops.push(item.id));
    if (item.id === 'delay') return new Promise(resolve => test.decodes.push(resolve));
    if (item.id === 'unsafe') return 'data:image/svg+xml;base64,AAAA';
    if (item.id !== 'now') return '';
    const canvas = document.createElement('canvas');
    canvas.width = 480; canvas.height = 270;
    const ink = canvas.getContext('2d');
    ink.fillStyle = '#fff'; ink.fillRect(0,0,480,270);
    ink.fillStyle = '#1d3556'; ink.font = '24px sans-serif';
    ink.fillText(item.title,40,90);
    ink.fillStyle = '#465d7f'; ink.font = '18px sans-serif';
    ink.fillText('仅用于合成测试',40,166);
    return (test.example = canvas.toDataURL());
   }
  });
  window.addEventListener('keydown',event => { if (event.ctrlKey && event.key === 's') test.shortcuts++; });
  test.update({});
 });
 const locator = selector => page.locator('.la-center ' + selector);
 const action = name => locator('[data-lc-action="'+name+'"]');
 const input = name => locator('[data-lc-input="'+name+'"]');
 const tab = name => locator('[data-lc-tab="'+name+'"]');
 const row = id => locator('[data-lc-row="'+id+'"]');
 const actions = () => page.evaluate(() => test.actions);
 const change = patch => page.evaluate(value => test.update(value),patch);
 const screenshot = async name => {
  if (process.env.LA_CENTER_SHOTS) await page.screenshot({path:path.join(process.env.LA_CENTER_SHOTS,name+'.png')});
 };
 const fits = async () => assert.deepEqual(await page.evaluate(() => Array.from(document.querySelectorAll(
  '.la-center,.lc-rail,.lc-screen,.lc-page,.lc-templates,.lc-dialog[open],.lc-fields,.lc-bar,.lc-items'
 )).filter(n => n.scrollWidth > n.clientWidth + 2).map(n=>n.className)),[]);
 assert.equal(await action('resume').isVisible(),false);
 assert.equal(await action('clearHistory').isVisible(),false);
 await screenshot('home');
 await action('new').click();
 await input('searchTemplates').fill('通知');
 await page.keyboard.press('Escape');
 assert.deepEqual(await actions(),[]);
 assert.equal(await action('new').evaluate(n => n === document.activeElement),true);
 await page.evaluate(() => test.update({rows:test.rows,active:true}));
 assert.equal(await locator('[data-lc-row]').count(),12);
 assert.equal(await row('undated').count(),0);
 assert.match(await row('foreign').textContent(),/保存时间/);
 assert.match(await row('foreign').textContent(),/手动保存/);
 assert.equal(await row('unsafe').locator('.lc-file svg').count(),0);
 assert.equal(await row('lost').locator('.lc-open').count(),0);
 await row('now').locator('img').waitFor();
 assert.deepEqual(await row('now').locator('img').evaluate(n => [n.naturalWidth,n.naturalHeight,getComputedStyle(n).objectFit]),[480,270,'contain']);
 assert.equal(await page.evaluate(() => test.calls.includes('lost') || test.calls.includes('id7')),false);
 assert.equal(await row('unsafe').locator('img').count(),0);
 await fits();
 await screenshot('recent');
 await tab('favorites').click();
 assert.equal(await locator('[data-lc-row]').count(),1);
 assert.equal(await page.evaluate(() => test.stops.includes('delay')),true);
 await page.evaluate(() => test.decodes.forEach(resolve => resolve(test.example)));
 await tab('history').click();
 assert.equal(await locator('[data-lc-row]').count(),13);
 await action('clearHistory').click();
 assert.equal(await action('cancel').evaluate(n => document.activeElement === n),true);
 await action('cancel').click();
 assert.deepEqual(await actions(),[]);
 await action('clearHistory').click();
 await action('clear').click();
 assert.deepEqual(await actions(),[['clear',null]]);
 await tab('all').click();
 assert.equal(await locator('[data-lc-row]').count(),14);
 assert.match(await row('undated').textContent(),/时间未记录/);
 assert.match(await row('undated').textContent(),/恢复稿/);
 await action('list').click();
 await action('filters').click();
 await input('project').selectOption('示范项目');
 await input('kind').selectOption('工作联系函');
 await input('format').selectOption('docx');
 await input('date').selectOption('today');
 assert.equal(await locator('[data-lc-row]').count(),1);
 await row('now').locator('.lc-favorite').click();
 await action('reset').click();
 await input('sort').selectOption('title');
 await input('search').fill('巡检计划');
 assert.equal(await locator('[data-lc-row]').count(),2);
 await row('lost').locator('.lc-relocate').click();
 await row('delay').locator('.lc-open').click();
 await input('search').press('Control+s');
 assert.equal(await page.evaluate(() => test.shortcuts),0);
 await change({ui:'en-US',notice:'<em>Example</em>'});
 assert.equal(await input('search').inputValue(),'巡检计划');
 assert.equal(await locator('.lc-notice em').count(),0);
 await action('new').click();
 await input('group').selectOption('工程与报事');
 await input('searchTemplates').fill('工作');
 await screenshot('templates');
 await locator('dialog [data-lc-template="原文B"]').click();
 await action('new').click();
 await locator('dialog [data-lc-template=""]').click();
 await action('resume').click();
 await action('pick').click();
 await action('settings').click();
 assert.deepEqual((await actions()).slice(1),[
  ['favorite','now'],['pick','lost'],['open','delay'],['create','原文B'],['create',''],
  ['resume',null],['pick',null],['settings',null]
 ]);
 await change({busy:true});
 assert.equal(await action('pick').isDisabled(),true);
 await change({busy:false,ui:'pt-MO',notice:''});
 await page.evaluate(() => document.documentElement.dataset.theme='dark');
 await page.setViewportSize({width:360,height:750});
 assert.equal(await action('pick').evaluate(n => getComputedStyle(n).backgroundColor),
  await page.locator('.la-center').evaluate(n => getComputedStyle(n).backgroundColor));
 assert.equal(await tab('all').innerText(),'Todos');
 assert.equal(await tab('all').getAttribute('aria-label'),'Todos os documentos');
 await fits();
 await screenshot('narrow');
 await action('new').click();
 await fits();
 await action('cancel').click();
 await page.evaluate(() => {test.view.destroy();test.view.destroy();test.update({});});
 assert.equal(await page.locator('.la-center').count(),0);
 assert.deepEqual(await page.evaluate(() => {
  const input=document.getElementById('original');
  return [input.value,input.selectionStart,input.selectionEnd];
 }),['原稿 💡',1,2]);
 assert.deepEqual(errors,[]);
 console.log('One offline synthetic document-centre session passed, with no file or editor operations.');
}
async function main() {
 const browser = await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.LA_CHROME || undefined,
  args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run']});
 try {
  const page=await browser.newPage({offline:true,acceptDownloads:false,viewport:{width:1260,height:830},locale:'zh-CN'});
  await run(page);
 } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
