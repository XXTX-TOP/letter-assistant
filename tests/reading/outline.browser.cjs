'use strict';
// One offline, synthetic interaction. --pages=30 and --pages=100 run only
// against the built editor in a hosted Linux job; never run them locally.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const geometryOnly=process.argv[2]==='--geometry';
const mode=geometryOnly?'--smoke':process.argv[2]||'--smoke';
assert.ok(['--smoke','--pages=30','--pages=100'].includes(mode));
if(mode!=='--smoke'){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(process.env.RUNNER_OS,'Linux');
}
const {chromium}=require('playwright-core');
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
const dock='#laReadingOutline';
const jump=dock+' .loJump';
const last=dock+' li:last-child .loJump';
const summary=page=>page.locator(jump).evaluateAll(items=>items.map(b=>[b.parentElement.dataset.level,b.firstChild.textContent,b.lastChild.textContent]));
const undo=process.platform==='darwin'?'Meta+z':'Control+z';
async function mount(page){
 if(mode==='--smoke'){
  await page.addStyleTag({content:read('src/reading/outline.css')});
  await page.addScriptTag({content:read('src/reading/outline.js')});
  assert.equal(await page.evaluate(()=>letterOutline.mount()&&letterOutline.mount()&&letterOutline.open()),true);
 }else{
  await page.locator('.lt-trigger:visible').first().click();
  await page.locator('[data-tool=outline]').click();
  await page.waitForSelector('#laReadingOutline:not([hidden])');
  assert.equal(await page.evaluate(()=>letterOutline.mount()&&letterOutline.mount()),true);
 }
 assert.equal(await page.locator(dock).count(),1);
 await settle(page);
}

// One short synthetic draft. Use actual scroll boxes and facing pages.
// A single post-focus layout change models an editor settling after a jump.
async function geometry(page){
 await page.addStyleTag({content:read('src/reading/spread.css')+
  '#sheets{--paper-width:230px;--la-page-gap:12px}#sheets>.frame{width:230px;height:700px}'+
  '#entry{padding-block:500px}#formatBar{height:42px}.editor{overflow-anchor:none}'});
 const source=await page.evaluate(()=>{
  const f=document.getElementById('body'),s=document.getElementById('sheets');
  s.setAttribute('data-la-pair','');
  window.letterIdentity=Symbol();window.edits=0;
  f.addEventListener('input',()=>edits++);
  let text='';
  for(const heading of ['一、设备登记','二、巡查安排','三、资料核对','四、复核归档','']){
   const frame=document.createElement('div'),paper=document.createElement('article');
   frame.className='frame';paper.className='paper';frame.append(paper);s.append(frame);
   for(const line of heading?[heading,...Array(4).fill('核对记录📋。')]:['最后一页。']){
    const p=document.createElement('div');p.className='para';p.dataset.offset=text.length;
    p.textContent=line;paper.append(p);text+=line+'\n';
   }
  }
  f.value=text;
  document.getElementById('desk').scrollTop=s.lastElementChild.offsetTop;
  return text;
 });
 await mount(page);
 const state=()=>page.evaluate(()=>{
  const f=document.getElementById('body'),editor=f.closest('.editor'),desk=document.getElementById('desk');
  const fields=f.getBoundingClientRect(),pane=editor.getBoundingClientRect();
  const paper=document.querySelector('#sheets .frame:nth-child(3) .para').getBoundingClientRect();
  return {chapter:document.querySelector('.loJump[aria-current] span')?.textContent,
   focus:document.activeElement===f,selection:[f.selectionStart,f.selectionEnd,f.selectionDirection],
   outer:editor.scrollTop,inner:f.scrollTop,preview:desk.scrollTop,
   visible:fields.top>=document.getElementById('formatBar').getBoundingClientRect().bottom&&fields.bottom<=pane.bottom,
   page3:Math.round(paper.top-desk.getBoundingClientRect().top),edits};
 });
 const end=await state();
 // Scrolling the preview alone may update the outline while the form
 // is above the textarea. It must not bring that field into view.
 await page.evaluate(()=>{
  const d=document.getElementById('desk'),p=document.querySelector('#sheets .frame:nth-child(3)');
  d.scrollTop+=p.getBoundingClientRect().top-d.getBoundingClientRect().top;
 });
 await settle(page);
 const scrolled=await state();
 await page.evaluate(()=>{
  const f=document.getElementById('body'),s=document.getElementById('sheets');
  letterIdentity=Symbol();f.setSelectionRange(f.value.length-3,f.value.length,'backward');
  s.replaceChildren(...s.children);
  document.getElementById('desk').scrollTop=f.closest('.editor').scrollTop=0;
  f.addEventListener('focus',()=>requestAnimationFrame(()=>{f.form.style.paddingTop='1000px'}),{once:true});
 });
 await settle(page);
 const reopened=await state();
 await page.locator(jump).nth(2).click();await settle(page);
 const first=await state();
 console.log('geometry',JSON.stringify({end,scrolled,reopened,first}));
 assert.equal(end.chapter,'四、复核归档');
 assert.equal(reopened.chapter,'一、设备登记');
 assert.equal(scrolled.chapter,'三、资料核对');
 assert.ok(!scrolled.focus&&!scrolled.outer&&scrolled.inner===end.inner);
 assert.deepEqual(scrolled.selection,end.selection);
 assert.deepEqual(reopened.selection,[source.length-3,source.length,'backward']);
 assert.ok(!reopened.focus&&!reopened.outer&&!reopened.preview);
 const at=source.indexOf('三、资料核对')+'三、资料核对'.length;
 assert.equal(first.chapter,'三、资料核对');
 assert.deepEqual(first.selection.slice(0,2),[at,at]);
 assert.ok(first.focus&&first.visible&&first.inner>0&&Math.abs(first.page3-18)<=1);
 // Reopening while editing must keep the user's selection. A fresh
 // gesture in the outer pane must win over a pending focus correction.
 const kept=await page.evaluate(()=>{
  const f=document.getElementById('body'),editor=f.closest('.editor');
  f.setSelectionRange(1,4,'backward');
  letterOutline.open();
  const kept=[document.activeElement===f,f.selectionStart,f.selectionEnd,f.selectionDirection];
  editor.scrollTop=0;
  document.querySelectorAll('.loJump')[1].click();
  editor.dispatchEvent(new WheelEvent('wheel',{deltaY:-500}));
  editor.scrollTop=0;
  return kept;
 });
 await settle(page);
 assert.deepEqual(kept,[true,1,4,'backward']);
 const final=await state();
 assert.equal(final.outer,0);
 assert.equal(final.edits,0);
 assert.equal(await page.inputValue('#body'),source);
 assert.equal(await page.locator('.laOutlineRuler').count(),0);
 console.log('PASS outline geometry: passive spread, reopen, first jump, selection and manual scroll');
}

async function smoke(page){
 // Reuse production chrome and detection. Only the small preview below is
 // controlled, so a stale page can be inspected before it is replaced.
 const css=read('src/header.html').split('<style>')[1].split('</style>')[0].replace(/%%\w+%%/g,'');
 await page.setContent('<html lang="zh-CN"><body><main><section class="editor"><div id="formatBar"></div>'+
  '<form id="entry"><textarea id="body" maxlength="50000"></textarea></form>'+
  '<form id="docEditor" hidden><div id="plainBody"><textarea id="docBody" data-doc="body"></textarea></div></form></section>'+
  '<section class="view"><div id="desk"><div id="sheets"></div></div></section></main></body></html>');
 await page.addStyleTag({content:css+read('src/workspace.css')+read('src/project-panel.css')+
  '#body,#docBody{height:140px;min-height:0}.frame{width:400px;height:430px;margin-bottom:20px}.paper{position:static;transform:none;padding:16px;width:100%}.para,.docP{position:static;font:14px/28px sans-serif}'});
 await page.addScriptTag({content:read('src/smart-format/detect.js')});
 if(geometryOnly)return geometry(page);
 const source='　 一、巡查计划  \n\n（ 一 ）说明文字\n（一）设备记录\n1. 表计核对\n（1）核对方法\n①留存凭据\n'+
  '读数为 2.8 千瓦。\n2026.12.31\n2.5 元\n1. 已完成核对。\n现场记录📋。\n'+
  '现场逐项核对，材料单独归档。\n'.repeat(8)+'二、移交\n（一）设备记录\n附图说明';
 await page.evaluate(text=>{
  window.signals=[];
  window.draw=(isDoc=false,extra=false)=>{
   const el=document.getElementById(isDoc?'docBody':'body');
   document.body.classList.toggle('composing',isDoc);
   document.getElementById('docEditor').hidden=!isDoc;
   const sheets=document.getElementById('sheets');
   sheets.replaceChildren();
   let offset=0;
   function next(){
    const frame=document.createElement('div');frame.className='frame';sheets.append(frame);
    const paper=document.createElement('article');paper.className='paper';frame.append(paper);
    return paper;
   }
   if(extra)next();
   let paper=next();
   for(const [i,line] of el.value.split('\n').entries()){
    if(i===10||i===20||isDoc&&i===2)paper=next();
    const value=line.trim().replace(isDoc?/^#{1,3}\s+/:/$^/,'');
    if(value){
     const block=document.createElement('div');
     block.className=isDoc?'docP':'para';
     if(isDoc){block.dataset.field='body';block.dataset.shift='0'}
     block.dataset.offset=offset+line.indexOf(value);
     const b=document.createElement('b');b.textContent=value;block.append(b);paper.append(block);
    }
    offset+=line.length+1;
   }
  };
  const field=document.getElementById('body');field.value=text;
  document.querySelector('.editor').addEventListener('input',e=>signals.push([e.target.id,e.inputType]));
  draw();
 },source);
 await mount(page);
 const ordinary=[['1','一、巡查计划','1'],['2','（一）设备记录','1'],['3','1. 表计核对','1'],['4','（1）核对方法','1'],
  ['5','①留存凭据','1'],['1','二、移交','3'],['2','（一）设备记录','3']];
 assert.deepEqual(await summary(page),ordinary);
 await page.click(last);await settle(page);
 const loc=await page.evaluate(()=>{
  const f=document.activeElement;
  return [f.id,f.selectionStart,f.selectionEnd,f.scrollTop,document.getElementById('desk').scrollTop,signals.length];
 });
 const at=source.lastIndexOf('（一）设备记录')+'（一）设备记录'.length;
 assert.deepEqual(loc.slice(0,3),['body',at,at]);
 assert.ok(loc[3]>0&&loc[4]>600&&loc[5]===0,JSON.stringify(loc));
 await page.evaluate(()=>draw(false,true));await settle(page);
 assert.equal((await summary(page)).at(-1)[2],'4');
 await page.evaluate(()=>document.querySelector('#sheets .frame:last-child .para:nth-child(2) b').textContent='旧稿');
 await settle(page);
 assert.equal((await summary(page)).at(-1)[2],'—');
 await page.evaluate(()=>draw());await settle(page);
 // Composition, including Enter, must remain entirely in the textarea.
 await page.focus('#body');
 await page.dispatchEvent('#body','compositionstart',{data:'x'});
 await page.click(jump+' >> nth=0');
 assert.deepEqual(await page.evaluate(()=>[document.activeElement.id,letterOutline.close(),signals.length]),['body',false,0]);
 await page.dispatchEvent('#body','compositionend',{data:''});await settle(page);
 await page.locator(dock+' .loRename').first().click();
 await page.selectOption(dock+' select','2');
 assert.equal(await page.inputValue(dock+' .loEdit input'),'（一）巡查计划');
 await page.fill(dock+' .loEdit input','（一）巡查安排');
 await page.click(dock+' .loApply');await settle(page);
 assert.equal(await page.inputValue('#body'),source.replace('一、巡查计划','（一）巡查安排'));
 assert.deepEqual(await page.evaluate(()=>signals),[['body','insertText']]);
 await page.keyboard.press(undo);await settle(page);
 assert.equal(await page.inputValue('#body'),source);
 assert.deepEqual(await page.evaluate(()=>signals.at(-1)),['body','historyUndo']);
 // Every previous anchor still matches, but the added duplicate has not
 // reached the preview. No old page number may be attributed to this text.
 await page.evaluate(()=>{
  const field=document.getElementById('body');
  field.value+='\n（一）设备记录';
  field.dispatchEvent(new Event('input',{bubbles:true}));
 });
 await settle(page);
 const pending=await summary(page);
 assert.equal(pending.length,ordinary.length+1);
 assert.ok(pending.every(row=>row[2]==='—'));
 await page.evaluate(()=>draw());await settle(page);
 assert.deepEqual((await summary(page)).at(-1),['2','（一）设备记录','3']);
 await page.evaluate(original=>{document.getElementById('body').value=original;draw()},source);
 await settle(page);
 assert.deepEqual(await summary(page),ordinary);
 await page.evaluate(()=>{
  document.getElementById('docBody').value='## 附件清单\n说明文字。\n### 复核事项';
  draw(true);
 });
 await settle(page);
 assert.deepEqual(await summary(page),[['2','## 附件清单','1'],['3','### 复核事项','2']]);
 await page.locator(jump).first().press('End');await page.keyboard.press('Enter');
 assert.deepEqual(await page.evaluate(()=>[document.activeElement.id,document.activeElement.selectionEnd]),
  ['docBody',(await page.inputValue('#docBody')).length]);
 await page.locator(dock+' .loRename').last().click();
 await page.fill(dock+' .loEdit input','### 复核资料');
 await page.keyboard.press('Enter');await settle(page);
 assert.equal(await page.inputValue('#docBody'),'## 附件清单\n说明文字。\n### 复核资料');
 await page.keyboard.press(undo);
 assert.equal(await page.inputValue('#docBody'),'## 附件清单\n说明文字。\n### 复核事项');
 assert.equal(await page.inputValue('#body'),source);
 await page.evaluate(()=>draw());await settle(page);
 await page.locator(jump).first().click();await settle(page);
 const scroll=async (sel,n)=>{
  await page.locator(sel).evaluate((el,y)=>{
   el.dispatchEvent(new Event('wheel'));el.scrollTop=y;
  },n);
  await settle(page);await settle(page);
 };
 const y=sel=>page.locator(sel).evaluate(el=>el.scrollTop);
 await scroll('#body',10000);
 assert.ok(await y('#desk')>200,'left scroll did not follow');
 const before=await page.locator('#body').evaluate(el=>[el.scrollTop,el.selectionStart,el.selectionEnd]);
 await settle(page);
 assert.equal(await y('#body'),before[0],'a preview echo moved the source');
 await scroll('#desk',0);
 assert.equal(await y('#body'),0,'right scroll did not follow');
 assert.deepEqual(await page.locator('#body').evaluate(el=>[el.selectionStart,el.selectionEnd]),before.slice(1));
 await page.uncheck(dock+' input[type=checkbox]');
 await scroll('#body',10000);
 assert.equal(await y('#desk'),0,'disabled sync moved preview');
 await page.locator(dock+' .loRename').last().click();
 await page.evaluate(()=>{document.getElementById('body').value='一、新稿';draw()});
 await settle(page);
 assert.equal(await page.locator(dock+' .loEdit').isVisible(),false);
 assert.deepEqual(await summary(page),[['1','一、新稿','1']]);
 await page.click(dock+' .loClose');
 assert.equal(await page.locator(dock).isVisible(),false);
 assert.equal(await page.inputValue('#body'),'一、新稿');
 assert.equal(await page.locator('.laOutlineRuler').count(),0);
 console.log('PASS synthetic outline: 5 levels, duplicate UTF-16 offsets, reflow, stale text and tail, IME events, undo x2, sync, caret, template switch');
}

async function hosted(page,target){
 const url=pathToFileURL(path.join(root,'dist/LetterAssistant.html')).href;
 const template=target===30,field=template?'docBody':'body';
 const name=template?'对外通知':'工作联系函',heading=template?'## 巡查分区':'一、巡查分区';
 const selector=template?'.docP[data-field="body"][data-offset]':'.para[data-offset]';
 const visibleHeading=template?heading.slice(3):heading;
 await page.goto(url);
 if(await page.evaluate(()=>globalThis.letterDocumentCenter?.state().home))
  await page.evaluate(kind=>letterDocumentCenter.action('create',kind),name);
 else await page.evaluate(kind=>projectUI.choose(kind),name);
 await page.locator('#'+field).waitFor({state:'visible'});
 await page.evaluate(()=>document.fonts.ready.then(()=>true));
 if(!template){await page.fill('#subject','关于设施巡查的函');await page.fill('#to','示例部门')}
 // Find the requested REAL number of sheets without assuming a line height,
 // a particular font or a fixed number of paragraphs per sheet.
 const result=await page.evaluate(({goal,field,heading})=>{
  const el=document.getElementById(field);
  const line=i=>i%20===0?heading:'核对现场记录。';
  const lines=Array.from({length:5200},(_,i)=>line(i));
  let lo=1,hi=lines.length;
  while(lo<=hi){
   const n=(lo+hi)>>1;
   const text=lines.slice(0,n).join('\n');
   if(text.length>el.maxLength)throw Error('Fixture exceeds field limit');
   el.value=text;el.dispatchEvent(new Event('input',{bubbles:true}));
   previewSync.flush();
   const count=document.querySelectorAll('#sheets>.frame').length;
   if(count===goal)return {count,n,headings:Math.ceil(n/20)};
   if(count<goal)lo=n+1;else hi=n-1;
  }
  throw Error('Unable to produce the requested page count');
 },{goal:target,field,heading});
 const source=await page.inputValue('#'+field);
 await mount(page);
 const report=await page.evaluate(({field,selector,visibleHeading})=>{
  const s=document.getElementById(field).value;
  const positions=new Map();
  [...document.querySelectorAll('#sheets>.frame')].forEach((p,i)=>{
   for(const node of p.querySelectorAll(selector)){
    if(node.textContent===visibleHeading)positions.set(+node.dataset.offset,i+1);
   }
  });
  const labels=[...document.querySelectorAll('#laReadingOutline .loJump small')];
  const mismatch=[...s.matchAll(new RegExp(visibleHeading,'g'))].filter((m,i)=>
   !positions.has(m.index)||String(positions.get(m.index))!==labels[i]?.textContent).length;
  return {field,mismatch,labels:labels.length,anchors:positions.size};
 },{field,selector,visibleHeading});
 assert.equal(report.mismatch,0);assert.equal(report.labels,result.headings);
 assert.equal(report.anchors,result.headings);
 await page.click(last);await settle(page);
 assert.equal(await page.locator('#'+field).evaluate(f=>f.selectionEnd),source.lastIndexOf(heading)+heading.length);
 assert.equal(await page.inputValue('#'+field),source);
 const visible=await page.evaluate(({selector,visibleHeading})=>{
  const r=document.getElementById('desk').getBoundingClientRect();
  const t=[...document.getElementById('sheets').querySelectorAll(selector)].filter(n=>n.textContent===visibleHeading).at(-1).getBoundingClientRect();
  return t.top>=r.top-1&&t.bottom<=r.bottom+1;
 },{selector,visibleHeading});
 assert.equal(visible,true);
 console.log('PASS hosted',result,report);
}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1240,height:720}});
  page.setDefaultTimeout(mode==='--smoke'?5000:30000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network request')});
  if(mode==='--smoke')await smoke(page);else await hosted(page,Number(mode.split('=')[1]));
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
