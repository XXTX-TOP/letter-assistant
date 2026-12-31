'use strict';
// Only synthetic, disposable browser profiles. Cold opens must not depend on
// previously visiting an editor or trigger a write to the article we opened.
const assert=require('node:assert/strict');
const {navigate}=require('./timing.cjs');

async function card(p,url,subject){
 await p.goto('about:blank');
 await p.goto(url);
 await p.locator('[data-lc-tab="all"]').click();
 const open=p.locator('[data-lc-row] .lc-open');
 await open.waitFor();
 if(subject){
  assert.equal(await open.locator('.lc-file').textContent(),subject);
  assert.match(await open.locator('.lc-kindName').textContent(),/工作聯絡函/);
  const kind=p.locator('[data-lc-input="kind"]'),search=p.locator('[data-lc-input="search"]');
  assert.equal(await kind.locator('option[value="工作联系函"]').textContent(),'工作聯絡函');
  await p.locator('[data-lc-action="filters"]').click();
  await kind.selectOption('工作联系函');
  for(const term of ['工作联系函','工作聯絡函']){
   await search.fill(term);
   assert.equal(await open.locator('.lc-file').textContent(),subject);
  }
 }
 assert.deepEqual(await p.evaluate(()=>letterDocumentCenter.state()),{home:true,loaded:false,active:false});
 await open.click();
}

async function letter(p,url){
 const subject='关于设备移交的函',body='请复核设备台账。\n已打开草稿';
 const data=await p.evaluate(({subject,body})=>{
  restore({subject,to:'示例单位',org:'合成项目',branch:'合成部门',date:'2026-12-29',seq:'013',body,embed:false,level:'加急'});
  revision++;remember();letterAppLocale.setUI('zh-Hant-HK');
  return localStorage.getItem(KEY);
 },{subject,body});
 assert.equal(JSON.parse(data).body,body);
 await card(p,url,subject);
 await p.waitForSelector('#body');
 const snap=ui=>p.evaluate(ui=>{
  if(ui)letterAppLocale.setUI(ui);
  return {title:$('subject').value,body:$('body').value,level:getDraft().level,data:localStorage.getItem(KEY),
   restored:!unopenedRecovery&&savedRevision===revision,status:$('state').textContent,notice:$('flash').textContent};
 },ui);
 for(const [ui,status,notice] of [[null,'已還原本機草稿','已開啟草稿'],
  ['en-GB','Local draft restored','Draft opened'],['zh-Hans-CN','已恢复本机草稿','已打开草稿']]){
  assert.deepEqual(await snap(ui),{title:subject,body,level:'加急',data,restored:true,status,notice});
 }
 const settings=await p.evaluate(()=>{
  const rows=[];
  letterAppLocale.setUI('pt-MO');
  $('letterLearnSettings').click();
  const original=$('letterLearnToggle'),value=original.checked;
  for(const ui of ['pt-MO','en-GB','zh-Hant-HK','zh-Hans-CN']){
   letterAppLocale.setUI(ui);
   rows.push([$('letterLearnSettings').textContent,$('letterLearnClose').textContent,
    $('pages').textContent,$('count').textContent,original===$('letterLearnToggle')&&original.checked===value,
    /\p{Script=Han}/u.test($('letterLearnDialog').innerText)]);
  }
  $('letterLearnClose').click();
  return rows;
 });
 assert.deepEqual(settings,[
  ['Sugestões','Fechar','A4 · 1 página','13 caracteres',true,false],
  ['Suggestions','Close','A4 · 1 page','13 characters',true,false],
  ['聯想設定','關閉','A4 · 1 頁','13 字',true,true],
  ['联想设置','关闭','A4 · 1 页','13 字',true,true]
 ]);
 assert.deepEqual(await snap(),{title:subject,body,level:'加急',data,restored:true,status:'已恢复本机草稿',notice:'已打开草稿'});
}

async function notice(p,url){
 const body='已打开草稿 · 关于设备确认的函';
 assert.equal(await p.evaluate(async body=>{
  if(!projectUI.choose('对外通知'))throw Error('template');
  $('docBody').value=body;$('docBody').dispatchEvent(new Event('input',{bubbles:true}));
  const result=await window.letterFinishWrites();letterAppLocale.setUI('en-GB');return result;
 },body),'');
 await card(p,url);
 await p.waitForSelector('#docBody');
 const rows=await p.evaluate(()=>['en-GB','pt-MO','zh-Hant-TW'].map(ui=>{
  letterAppLocale.setUI(ui);
  return [$('state').textContent,$('flash').textContent,letterAppLocale.templateName('对外通知'),$('docBody').value];
 }));
 for(const [i,prefix] of ['Restored','Recuperado','已還原'].entries()){
  const [status,message,kind,value]=rows[i];
  assert.equal(status,prefix+' · '+kind);assert(message.includes(kind));assert.equal(value,body);
 }
 const result=await p.evaluate(async()=>{
  letterAppLocale.setUI('en-US');showPendingDraft();await Promise.resolve();
  const node=$('state').firstChild;
  showPendingDraft();await Promise.resolve();
  const same=node===$('state').firstChild;
  $('state').textContent='已恢复 · 合成文稿XYZ';notify('请手动保存草稿');
  letterAppLocale.setUI('pt-MO');
  return [same,node.data,$('state').textContent,$('flash').textContent];
 });
 assert.deepEqual(result,[true,'Saving draft…','已恢复 · 合成文稿XYZ','请手动保存草稿']);
}

async function photo(p,url){
 const seed=await p.evaluate(async()=>{
  const canvas=document.createElement('canvas');canvas.width=37;canvas.height=61;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#2c5c71';ctx.fillRect(3,16,25,31);
  const png=canvas.toDataURL('image/png');
  const d={...getDraft(),subject:'测试设备报修',body:'保留这张图片',blocks:[{kind:'photo',caption:'虚构设备',
   advice:'',problem:'',place:'',drawing:'',trade:'',pics:[{w:37,h:61,url:png}]}]};
  await photoDrafts.save(d,'合成带图草稿');await photoDrafts.flush();letterAppLocale.setUI('en-SG');
  return {id:photoDrafts.active('工作联系函'),png};
 });
 assert(seed.id);
 await card(p,url);
 await p.waitForSelector('#body');
 const result=await p.evaluate(seed=>{
  const content=getDraft(),status=$('state').textContent;
  const same=content.blocks[0].pics[0].url===seed.png;
  letterAppLocale.setUI('zh-Hant-TW');
  return [content.body,status,$('state').textContent,same,JSON.stringify(content)===JSON.stringify(getDraft()),
   photoDrafts.ownsPhoto('工作联系函',seed.id),photoDrafts.active('工作联系函')===seed.id,savedRevision===revision];
 },seed);
 assert.deepEqual(result,['保留这张图片','Draft with images restored','已還原含圖片的草稿',true,true,true,true,true]);
 await p.evaluate(()=>letterAppLocale.setUI('en-US'));
 await p.goto('about:blank');await p.goto(url);
 await p.locator('[data-lc-tab="all"]').click();
 const open=p.locator('[data-lc-row] .lc-open');await open.waitFor();
 // Corrupt only this fixture. Header and active pointer are still intact.
 const prior=await p.evaluate(async()=>{
  const name='bfwy.photo-drafts.1';
  const snapshot=[localStorage.getItem(name+'.active.工作联系函'),localStorage.getItem('bfwy.letter.draft.1')];
  const db=await new Promise((resolve,reject)=>{
   const req=indexedDB.open(name);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
  try{
   await new Promise((resolve,reject)=>{
    const tx=db.transaction('pictures','readwrite');
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    tx.objectStore('pictures').clear();
   });
  }finally{db.close()}
  return snapshot;
 });
 assert.equal(prior[0],seed.id);
 await open.click();
 await p.waitForFunction(()=>document.querySelector('#documentRoot .lc-notice')?.textContent.includes('Unable to open'));
 assert.deepEqual(await p.evaluate(()=>letterDocumentCenter.state()),{home:true,loaded:true,active:false});
 assert.deepEqual(await p.evaluate(()=>[localStorage.getItem('bfwy.photo-drafts.1.active.工作联系函'),
  localStorage.getItem('bfwy.letter.draft.1')]),prior);
}

module.exports=async function(browser,url){
 for(const check of [letter,notice,photo]){
  const page=await browser.newPage({locale:'en-US',offline:true,acceptDownloads:false,viewport:{width:1360,height:940}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/iu.test(r.url()))errors.push('external request')});
  page.setDefaultTimeout(3500);
  try{
   await navigate(page,url+'#editor','recover-'+check.name);await page.waitForSelector('#body');
   await check(page,url);
   assert.deepEqual(errors,[]);
  }finally{await page.close()}
 }
 console.log('Cold recovery cards, verified photo reader, localized draft receipts and unchanged contents passed.');
};
