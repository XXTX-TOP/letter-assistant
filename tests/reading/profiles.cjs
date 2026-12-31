'use strict';
// Single offline synthetic round trip. Never open a user document or write a download.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROMIUM_FOR_TEST});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:false,viewport:{width:1024,height:820}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const src=name=>path.join(__dirname,'../../src',name);
  // The unrelated document viewer observes its mount point when its script loads.
  await page.setContent('<main id="desk" hidden><div id="wordPaper"></div></main>');
  await page.evaluate(()=>{
   window.$=id=>document.getElementById(id);
   window.previewDeskWidth=el=>el.clientWidth;
  });
  await page.addStyleTag({path:src('reading/profiles.css')});
  await page.addStyleTag({path:src('reading/styles.css')});
  const layout=fs.readFileSync(src('layout.js'),'utf8').replace("'%%PRINT_RULES%%'",()=>fs.readFileSync(src('print-rules.json'),'utf8'));
  await page.addScriptTag({content:layout});
  for(const file of ['word-review','word-style','word-view','smart-format/plan','smart-format/engine','reading/profiles'])
   await page.addScriptTag({path:src(file+'.js')});
  const disabled=await page.evaluate(()=>{
   letterProfiles.open();
   return document.querySelector('#readingProfiles [data-ui=send]').disabled;
  });
  await page.addScriptTag({path:src('reading/styles.js')});
  const result=await page.evaluate(async()=>{
   const ui=id=>document.querySelector('#readingProfiles [data-ui="'+id+'"]');
   const click=id=>ui(id).click();
   const fill=(name,value)=>{
    const field=document.querySelector('#readingProfiles [name="'+name+'"]');
    if(field.disabled)throw Error(name+' disabled');
    field.value=value;
    field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input'));
   };
   let exported;
   globalThis.download=blob=>{exported=blob};
   async function snapshot(){
    click('export');
    return JSON.parse(await exported.text());
   }
   async function send(){
    click('send');
    await Promise.resolve();
    const panel=document.querySelector('#letterStylesPanel[open]');
    if(!panel)throw Error(ui('message').textContent||'样式面板未打开');
    const closed=new Promise(resolve=>panel.addEventListener('close',resolve,{once:true}));
    panel.querySelector('[name=select]').click();
    if(panel.open)throw Error(panel.querySelector('[role=status]').textContent);
    await closed;
    letterProfiles.open();
    return letterStyles.current();
   }
   letterProfiles.open();
   const pending=ui('pending').textContent;
   const example=await send();
   function copy(stage){
    click('copy');
    for(const [k,v] of Object.entries({name:'合成学校',degree:'硕士',major:'合成专业',stage,year:'2026'}))fill(k,v);
    click('confirm');
   }
   copy('送审');
   fill('kind','official');
   fill('title','合成文件');
   fill('latin','Test Latin');
   fill('indentUnit','char');
   fill('indent','2');
   fill('before','0');
   fill('line','10');
   const blocked=ui('send').disabled;
   fill('line','24');
   document.querySelector('[data-role=part]').click();
   fill('scope','仅第一部');
   const first=await snapshot();
   copy('定稿');
   fill('size','14');
   const second=await snapshot();
   const secondPanel=await send();
   ui('list').value='3';
   ui('list').dispatchEvent(new Event('change'));
   const retained=await snapshot();
   const retainedPanel=await send();
   const file=ui('file'),transfer=new DataTransfer();
   transfer.items.add(new File([JSON.stringify({...first,styles:{body:{font:'错误数据'}}})],'test.json'));
   file.files=transfer.files;
   await file.onchange({target:file});
   const imported=await snapshot();
   const importedPanel=await send();
   const plan=letterFormatPlan.plan([{id:'a',kind:'paragraph',text:'合成',locked:false}],
    [{id:'a',role:'body',uncertain:false}],importedPanel.profile,['a']);
   const count=ui('list').length;
   click('blank');
   for(const [k,v] of Object.entries({type:'office',name:'合成机构',stage:'拟稿',year:'2027'}))fill(k,v);
   click('confirm');
   const blank=ui('send').disabled;
   const office=await snapshot();
   return {pending,blank,office,count,secondPanel,retainedPanel,importedPanel,blocked,example,first,second,retained,imported,
    applied:plan.changes[0].after,valid:Object.values(importedPanel.profile).every(s=>wordReview.compatible(s))};
  });
  assert.deepEqual(errors,[]);
  assert.ok(disabled&&result.blocked&&result.valid);
  assert.match(result.pending,/仅涉及提交材料/);
  assert.doesNotMatch(JSON.stringify(result.example),/edu\.cn|大学/);
  assert.equal(result.example.format,'letter-styles/1');
  assert.equal(result.example.base,'paper');
  assert.match(result.example.name,/示例/);
  assert.equal(result.example.profile.body.indent,480);
  assert.match(result.secondPanel.name,/待核.*定稿/);
  assert.match(result.retainedPanel.name,/待核.*送审/);
  assert.deepEqual(result.secondPanel.profile,result.second.styles);
  assert.deepEqual(result.retainedPanel.profile,result.first.styles);
  assert.deepEqual(result.importedPanel,result.retainedPanel);
  assert.equal(result.first.verification,'pending');
  assert.equal(result.first.scope.stage,'送审');
  assert.equal(result.first.source.title,'合成文件');
  assert.ok(result.first.review.sourceMissing.includes('条款或页码'));
  assert.equal(result.first.rows.part.scope,'仅第一部');
  assert.equal(result.first.styles.part,undefined);
  assert.equal(result.first.rows.body.latin,'Test Latin');
  assert.equal(result.applied.latin,undefined);
  assert.equal(result.applied.chars,'200');
  assert.equal(result.applied.before,0);
  assert.equal(result.applied.line,480);
  assert.equal(result.applied.size,12);
  assert.equal(result.second.rows.part.scope,undefined);
  assert.equal(result.second.scope.stage,'定稿');
  assert.deepEqual(result.second.source,{kind:'personal'});
  assert.equal(result.second.styles.body.size,14);
  assert.equal(result.count,6);
  assert.ok(result.blank);
  assert.equal(result.office.scope.type,'office');
  assert.deepEqual(result.office.styles,{});
  assert.ok(result.office.review.missing.includes('body'));
  assert.deepEqual(result.first,result.retained);
  assert.deepEqual(result.first,result.imported);
  assert.deepEqual(result.first.styles.body,result.applied);
  console.log('PASS reading profiles: real styles panel, isolated stages, pending source, JSON round trip, smart-format plan');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
