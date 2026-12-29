'use strict';
// Exercise each existing template on an offline page. The AppKit endpoint is
// simulated here, real NSTextView checks live in native-body-window.js.
require('../hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const {readFileSync,writeFileSync}=require('node:fs');
const path=require('node:path');
const api=require('../../src/project.js');

function fields(kind){
 if(kind==='工作联系函')return 'letter';
 const {daily,handover,sheet,contract}=api.blank(kind);
 if(daily||handover||sheet||contract)return 'separate';
 if(api.team.is(kind)||kind===api.meetingNotice.kind)return 'fulltext';
 return 'body';
}

(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.argv[2]||'chrome'});
 const failures=[],results=[];
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1460,height:980}});
  page.on('pageerror',()=>failures.push('page exception'));
  page.on('request',r=>{if(/^https?:/.test(r.url()))failures.push('external request')});
  page.on('dialog',async dialog=>{failures.push('unexpected dialog');await dialog.dismiss()});
  await page.addInitScript(()=>{
   window.openings=[];
   window.webkit={messageHandlers:{letterDesktop:{postMessage(){}},nativeBody:{
    postMessage(message){window.openings.push(message);return Promise.resolve(true)}
   }}};
  });
  await page.goto(pathToFileURL(path.resolve('dist/macos/LetterAssistant.html')).href+'#editor');
  const names=Array.from(api.catalog.items.keys());
  assert.deepEqual(await page.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   return [...projectDocs.catalog.items.keys()];
  }),names);
  assert(names.includes('工作联系函')&&names.includes('公告')&&names.includes('户内整改日报'));
  for(const kind of names){
   const mode=fields(kind);
   const group=api.catalog.items.get(kind).group;
   const outcome=await page.evaluate(async({kind,mode})=>{
    const web=globalThis.letterNativeBody;
    const letter=mode==='letter';
    const el=$(letter?'body':'docBody'),button=$(letter?'nativeBodyOpen':'nativeDocBodyOpen');
    const side=$(letter?'nativeBodySide':'nativeDocBodySide');
    const visible=control=>!!control?.getClientRects().length;
    if(!web||!projectUI.choose(kind)||projectUI.kind!==kind)return 'could not load';
    const model=()=>letter?getDraft():projectUI.get();
    const stamp=()=>letter?revision:projectUI.stamp;
    const count=openings.length;
    // No hidden, stale, or structured body may be edited through the menu.
    if(mode==='separate'||mode==='fulltext'){
     const prior=JSON.stringify(model()),at=stamp();
     if(visible(el)||visible(button)||visible(side)||await web.openCurrent()||await web.openCurrent(true)||openings.length!==count||
        stamp()!==at||JSON.stringify(model())!==prior)return 'structured guard';
     if(mode==='separate')return 'protected';
     const toggle=$(kind===projectDocs.meetingNotice.kind?'meetEdit':'teamMode');
     if(!visible(toggle)||toggle.textContent!=='编辑全文')return 'missing switch';
     toggle.click();
    }
    if(!visible(el)||!visible(button)||button.disabled)return 'missing button';
    const before=el.value,base=stamp(),pos=before.length;
    if(model().body!==before)return 'different data source';
    el.focus({preventScroll:true});el.setSelectionRange(pos,pos);
    if(!await web.openCurrent())return 'did not open';
    const {key,id,text,start,count:size}=openings.at(-1);
    if(openings.length!==count+1||key!=='open'||text!==before||start!==pos||size!==0||
       !button.disabled)return 'payload mismatch';
    const marker='𠮷验';
    function send(seq,removed,inserted){
     const length=pos+inserted.length;
     return web.apply({key:'edit',id,revision:seq,baseRevision:seq-1,beforeLength:pos+removed.length,
      location:pos,removed,inserted,length,start:length,count:0});
    }
    if(!send(1,'',marker)||model().body!==before+marker||stamp()!==base+1)return 'one edit';
    if(!send(2,marker,'')||model().body!==before||stamp()!==base+2)return 'undo edit';
    if(!web.finish(id,2,pos,0)||button.disabled||el.value!==before||el.selectionStart!==pos||
       el.selectionEnd!==pos||document.activeElement!==el)return 'return focus';
    const checkpoint=stamp();
    if(!visible(side)||side.disabled||side.getAttribute('aria-keyshortcuts')!=='Shift+Alt+Meta+E'||
       !await web.openCurrent(true))return 'missing side command';
    const split=openings.at(-1);
    if(openings.length!==count+2||split.key!=='openSide'||split.text!==before||split.start!==pos||
       split.count!==0||!side.disabled||!button.disabled||!document.documentElement.classList.contains('nativeBodySide')||
       !web.finish(split.id,0,pos,0)||side.disabled||button.disabled||stamp()!==checkpoint||
       model().body!==before||document.documentElement.classList.contains('nativeBodySide'))return 'split cleanup';
    return 'edited';
   },{kind,mode});
   assert.equal(outcome,mode==='separate'?'protected':'edited',kind+' / '+mode+' / '+outcome);
   assert.deepEqual(failures,[],kind);
   results.push({group,kind,mode,outcome});
  }
  const counts={};
  for(const category of ['letter','body','fulltext','separate']){
   counts[category]=results.filter(d=>d.mode===category).length;
   assert(counts[category]>0,category);
  }
  const report={sha:process.env.GITHUB_SHA,suite:'mac-body-catalog',environment:'offline-chromium-mock',
   templates:results.length,groups:api.catalog.groups.size,counts,results};
  if(process.argv[3]){
   const json=process.argv[3],html=json.replace(/\.json$/,'.html');
   assert.notEqual(html,json);
   assert.match(process.env.GITHUB_RUN_ID,/^[1-9]\d*$/);
   report.run=process.env.GITHUB_RUN_ID;
   const template=readFileSync(path.join(__dirname,'native-body-guide.html'),'utf8');
   const slot='/*RESULT*/null';
   assert.equal(template.split(slot).length,2);
   const data=JSON.stringify(report).replaceAll('<','\\u003c');
   writeFileSync(json,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
   writeFileSync(html,template.replace(slot,()=>data),{flag:'wx'});
   // Read the actual self-contained file offline, including narrow screens.
   const guide=await browser.newPage({offline:true});
   guide.setDefaultTimeout(4000);
   guide.on('pageerror',()=>failures.push('guide exception'));
   guide.on('request',r=>{if(!r.url().startsWith('file:'))failures.push('guide network request')});
   await guide.goto(pathToFileURL(path.resolve(html)).href);
   const search=guide.locator('#search'),title=guide.locator('#title'),items=guide.locator('#list button');
   // Text content alone cannot detect missing CJK glyphs in the screenshots.
   await guide.evaluate(()=>document.fonts.ready.then(()=>true));
   const cdp=await guide.context().newCDPSession(guide);
   await cdp.send('DOM.enable');await cdp.send('CSS.enable');
   const {root}=await cdp.send('DOM.getDocument');
   async function checkChineseTitle(){
    const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#title'});
    const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
    const chinese=fonts.filter(f=>f.familyName.includes('Noto Sans CJK')&&!f.isCustomFont);
    const glyphs=chinese.reduce((sum,font)=>sum+font.glyphCount,0);
    assert.equal(glyphs,[...await title.textContent()].length,
     'Missing CJK glyphs on the offline guide: '+JSON.stringify(fonts));
    console.log('PASS offline guide CJK rendering',chinese.map(f=>f.familyName),glyphs);
   }
   const wideEnough=()=>guide.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
   for(const [size,width,height] of [['desktop',1240,940],['mobile',390,844]]){
    await guide.setViewportSize({width,height});
    await guide.locator('#clear').click();
    assert.equal(await items.count(),results.length);
    assert.equal(await title.textContent(),'工作联系函');
    await checkChineseTitle();
    assert(await wideEnough());
    await guide.screenshot({path:html.replace('.html','-'+size+'.png'),fullPage:true});
    await guide.locator('button[data-mode=fulltext]').click();
    assert.equal(await items.count(),counts.fulltext);
    await search.fill('会议通知');
    assert.equal(await items.count(),1);
    assert((await guide.locator('#steps').textContent()).includes('编辑全文'));
    assert((await guide.locator('#steps').textContent()).includes('分栏编辑'));
    await guide.locator('#clear').click();
    await search.fill('工程整改进度汇报');
    assert.equal(await title.textContent(),'工程整改进度汇报（集团版）');
    assert(!await guide.locator('#shortcuts').isVisible());
    assert(!(await guide.locator('#steps').textContent()).includes('分栏编辑'));
    assert(await wideEnough());
    await search.fill('不匹配的合成用例');
    assert.equal(await items.count(),0);
    assert(!await guide.locator('#route').isVisible());
    await guide.locator('#clear').click();
    await guide.locator('button[data-mode=direct]').click();
    assert.equal(await items.count(),counts.letter+counts.body);
    await search.fill('公告');
    await guide.locator('#list').getByText('公告',{exact:true}).click();
    assert.equal(await title.textContent(),'公告');
    await checkChineseTitle();
    assert(await guide.locator('#shortcuts').isVisible());
    assert((await guide.locator('#shortcuts').textContent()).includes('⇧⌥⌘E'));
   }
   assert.deepEqual(failures,[]);
   console.log('PASS offline template guide, name search, filter states and wide/narrow layouts');
  }
  console.log('PASS offline Mac template entry and protected specialized inputs',results.length,counts);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
