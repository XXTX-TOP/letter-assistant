// One isolated shell, generated from live resources. No full build or personal drafts.
;(() => {
 'use strict';
 const assert = require('node:assert/strict');
 const {execFileSync} = require('node:child_process');
 const {readFileSync} = require('node:fs');
 const path = require('node:path');
 const {chromium} = require('playwright-core');
 const root = path.resolve(__dirname, '../..');
 const tags = ['zh-Hans-CN','zh-Hant-HK','zh-Hant-MO','zh-Hant-TW','en-GB','en-US','en-SG','pt-MO'];
 const menus = {
  'menu.smartFormat':'智能套版', 'menu.batchGenerate':'批量出文',
  'menu.documentTools':'文书工具', 'menu.multiDocument':'多文档',
  'menu.textCleanup':'文字校验与净化', 'menu.outline':'大纲导航',
  'menu.pageStyles':'页面与样式', 'menu.schoolsInstitutions':'学校与机构', 'menu.batchFormat':'批量套版'
 };
 async function run() {
  const shell = execFileSync('python3', ['-IB','tests/app-locale/fixture.py'], {cwd:root,encoding:'utf8',maxBuffer:2**20});
  const dialogs = ['smart-format','batch'].map(dir => readFileSync(path.join(root,'src',dir,'dialog.html'),'utf8')).join('\n');
  const browser = await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.LA_CHROME||undefined,
   args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run']});
  try {
   const page = await browser.newPage({offline:true,acceptDownloads:false,serviceWorkers:'block'});
   const errors = [];
   page.on('pageerror',e => errors.push(e.message));
   page.on('request',r => {if(/^https?:/iu.test(r.url()))errors.push('external request')});
   const mark = '<script id="laAppLocale">';
   assert.ok(shell.includes(mark));
   // The fixture omits both dialogs. Insert the current fragments before the shell captures labels.
   await page.setContent(shell.replace(mark,()=>dialogs + mark));
   const results = await page.evaluate(({tags,menus}) => {
    const api = window.letterAppLocale;
    const el = id => document.getElementById(id);
    const buttons = ['formatLaunch','formatProject','formatOriginal','batchLaunch'];
    const body = el('body'), docBody = el('docBody'), font = el('sfFace');
    const mask = el('batchPanel').content.querySelector('#bxMask');
    body.value = '批量出文 {{字段名}}';
    docBody.value = '多文档　智能套版';
    font.selectedIndex = 1;
    const snapshot = () => [body.value,docBody.value,font.value,mask.value,el('sheets').textContent];
    const original = snapshot();
    // Detached opt-in controls prove the ID contract without inventing a production button.
    const host = document.createElement('div');
    for (const id of Object.keys(menus)) {
     const button = document.createElement('button');
     button.dataset.laText = id;
     host.append(button);
    }
    const rows = [...tags,'zh-Hans-CN'].map(tag => {
     if(!api.setUI(tag)||api.get().ui!==tag)throw new Error(tag);
     window.letterLocaleUI.updateLabels(host,tag);
     // Bind the empty template on the first non-default switch. Clones
     // must retain localized labels through all later switches and back.
     const clone=el('batchPanel').content.cloneNode(true);
     for(const [id,key,attr] of [['bxDownload','bxDownload'],['bxClose','bxClose','aria-label'],['bxTag','bxTagHint','placeholder']]){
      const node=clone.querySelector('#'+id);
      const rendered=attr?node.getAttribute(attr):node.textContent;
      if(!rendered||rendered!==api.text('panel.'+key))throw new Error('Template label '+tag+' '+id);
     }
     return {tag,values: Object.keys(menus).map(k=>api.text(k,'')),bound:[...host.children].map(n=>n.textContent),
      buttons:buttons.map(id=>el(id).textContent.trim()),state:snapshot(),location:api.text('panel.bxLocation'),
      doc:api.text('panel.bxDoc'),pattern:api.text('panel.bxMaskHint'),fallback:api.text('test.unregistered','原标签')};
    });
    return {original,rows};
   },{tags,menus});
   for (const {tag,values,bound,buttons,state,location,doc,pattern,fallback} of results.rows) {
    assert.deepEqual(bound,values,tag);
    assert.equal(new Set(values).size,Object.keys(menus).length,tag);
    if(tag==='zh-Hans-CN')assert.deepEqual(values,Object.values(menus));
    else values.forEach((v,i)=>assert.ok(v.trim() && v!==Object.values(menus)[i],tag+' '+Object.keys(menus)[i]));
    assert.deepEqual(buttons,[values[0],values[0],values[0],values[1]],tag);
    assert.deepEqual(state,results.original,tag);
    assert.equal(fallback,'原标签');
    assert.ok(doc.includes('{{字段名}}'),tag);
    assert.deepEqual(pattern.match(/\{[^{}]+\}/gu),['{模板}','{标题}','{文号}','{记录ID}','{序号}'],tag);
    if(tag.startsWith('en-'))assert.ok(location.includes(tag==='en-US'?'center':'centre'),tag);
   }
   assert.deepEqual(errors,[]);
   console.log('PASS',tags.length,'locales + return to zh-Hans-CN, 4 editor buttons,',Object.keys(menus).length,
    'menu IDs, fallback, field tokens, font and file values, draft and preview text. No external requests.');
  } finally {
   await browser.close();
  }
 }
 run().catch(e=>{console.error(e);process.exitCode=1});
})();
