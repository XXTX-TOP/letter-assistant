'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url');
const assert=require('node:assert/strict'),path=require('node:path');

(async()=>{
 const executablePath=process.env.LETTER_GENERAL_TEST_CHROMIUM;
 const browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{channel:process.argv[3]||'chrome'})});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1420,height:960}});
  p.setDefaultTimeout(6000);
  const errors=[];let network=0,downloads=0;
  p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  p.on('request',r=>{if(/^https?:/.test(r.url()))network++});p.on('download',()=>downloads++);
  await p.goto(pathToFileURL(path.resolve(process.argv[2])).href+'#editor');
  await p.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   restore({...defaults(),org:'虚构甲单位',to:'示例单位',subject:'合成补全复核',embed:false});render();
   // A synthetic bridge only. A dictionary hit must never be replaced by a late reply.
   window.__shortCalls=[];
   window.webkit={messageHandlers:{letterSemantic:{postMessage(m){
    if(m.action==='cancel'){window.__shortCalls.push({m});return Promise.resolve(true)}
    return new Promise(resolve=>window.__shortCalls.push({m,resolve}));
   }}}};
   letterSemanticCompletion.setReady(true);
  });
  const field=p.locator('#body'),hint=p.locator('#body+.letterCompletion');
  const suggestions=()=>p.evaluate(()=>window.__shortCalls.filter(c=>c.m.action==='suggest').length);
  const type=async(left,right='')=>{
   await field.focus();
   // Seed the existing suffix as restored text, not a second typed request.
   await field.evaluate((el,tail)=>{
    el.value=tail;el.setSelectionRange(0,0);
    el.dispatchEvent(new Event('input',{bubbles:true}));
   },right);
   await p.keyboard.insertText(left);
  };
  const check=async(text,absent)=>{
   assert.equal(await field.inputValue(),text);
   await p.waitForFunction(({text,absent})=>{
    const shown=document.getElementById('sheets').textContent.replace(/\s/g,'');
    return shown.includes(text)&&(!absent||!shown.includes(absent));
   },{text,absent});
  };
  const key=options=>field.evaluate((el,opts)=>el.dispatchEvent(new KeyboardEvent('keydown',
   {key:'Tab',bubbles:true,cancelable:true,...opts})),options);
  const visible=()=>hint.waitFor({state:'visible'});

  // The strip must not paint over existing text or place the suffix on paper.
  const tail='设备待核。',left='给排',whole='给排水'+tail;
  await type(left,tail);await visible();
  assert.equal(await hint.getAttribute('data-presentation'),'strip');
  assert(await p.locator('.letterCompletionGhost').isHidden());
  await check(left+tail,whole);
  assert(await key({repeat:true}));await check(left+tail,whole);
  await type(left,tail);await visible();
  await p.keyboard.press('Tab');await check(whole,left+tail);
  assert.deepEqual(await field.evaluate(e=>[e.selectionStart,e.selectionEnd]),[3,3]);
  await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');
  await check(left+tail,whole);
  await type('存','隐患。');await visible();
  await p.keyboard.down('Tab');await p.keyboard.down('Tab');await p.keyboard.up('Tab');
  await check('存在隐患。','存在在隐患。');

  for(const prefix of ['请施工','请联系施工']){
   await type(prefix,'到场复核。');await visible();
   assert.equal(await hint.getAttribute('data-candidate-source'),'general-choices');
   assert(await key({}));await check(prefix+'到场复核。',prefix+'单位到场复核。');
   await type(prefix,'到场复核。');await visible();
   await hint.getByRole('button',{name:'采纳备选文字 单位',exact:true}).click();
   await check(prefix+'单位到场复核。',prefix+'到场复核。');
  }
  await type('请联系施工','单位已到场。');await p.waitForTimeout(750);
  assert(await hint.isHidden());assert(await key({}));await check('请联系施工单位已到场。','单位单位');

  // Restore the committed text on an IME cancellation. A stale suggestion
  // cannot consume Tab during composition, after cancellation or after blur.
  await type('消');await visible();assert(await key({isComposing:true}));
  await field.evaluate(el=>{
   el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
   el.value='消fang';el.setSelectionRange(5,5);
   el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText',isComposing:true}));
  });
  assert(await key({}));assert.equal(await field.inputValue(),'消fang');
  await field.evaluate(el=>{
   el.value='消';el.setSelectionRange(1,1);
   el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText',isComposing:true}));
   el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}));
  });
  await p.waitForTimeout(200);assert(await hint.isHidden());assert(await key({}));
  await check('消','消防');assert.doesNotMatch(await p.textContent('#sheets'),/fang/);
  await type('给排');await visible();await field.blur();assert(await hint.isHidden());
  await check('给排','给排水');
  await type('请联系施工');await visible();await p.waitForTimeout(750);
  assert.equal(await suggestions(),0);assert(await hint.isVisible());

  // Positive control proves the mock did receive a real fallback. It must
  // get only committed left context and be cancelled on the next edit.
  await type('关于项目事项，','\n右侧合成标记。');
  await p.waitForFunction(()=>window.__shortCalls.some(c=>c.m.action==='suggest'));
  const request=await p.evaluate(()=>window.__shortCalls.find(c=>c.m.action==='suggest').m);
  assert.deepEqual(Object.keys(request).sort(),['action','id','kind','prefix']);
  assert.equal(request.prefix,'关于项目事项，');
  await type('施工单');await visible();
  assert(await p.evaluate(id=>window.__shortCalls.some(c=>c.m.action==='cancel'&&c.m.id===id),request.id));
  await p.evaluate(id=>window.__shortCalls.find(c=>c.m.action==='suggest'&&c.m.id===id).resolve('过期建议。'),request.id);
  assert.equal(await hint.getAttribute('data-candidate-source'),'word');
  await p.keyboard.press('Tab');await check('施工单位','过期建议');
  await type('房号待核实。\n关于项目事项，');await p.waitForTimeout(750);
  assert.equal(await suggestions(),1);assert(await hint.isHidden());
  assert.deepEqual(errors,[]);assert.equal(network,0);assert.equal(downloads,0);
  console.log('PASS short completion: preserved text, preview, undo, Tab, IME cancellation and mock fallback');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
