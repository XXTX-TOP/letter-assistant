'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'msedge',headless:true});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1536,height:1024},colorScheme:'dark'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.setDefaultTimeout(6500);
  const ready=()=>p.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)});
  const theme=name=>p.waitForFunction(value=>document.documentElement.dataset.theme===value,name);
  await p.goto(pathToFileURL(process.argv[2]).href+'#editor');await ready();
  await theme('dark');
  assert.equal(await p.evaluate(()=>typeof macWorkspace),'undefined');
  const paper=()=>p.evaluate(()=>[...document.querySelectorAll('.paper')].map(s=>[getComputedStyle(s).backgroundColor,s.offsetWidth,s.offsetHeight,s.innerText]));
  const sheets=await paper();assert.equal(sheets[0][0],'rgb(255, 255, 255)');
  assert.equal(await p.locator('#guideDialog').count(),0);
  await p.click('#guideButton');
  await p.fill('#guideSearch','归档时间');
  assert.match(await p.locator('#guideDialog article').innerText(),/发文台账/);
  assert(!await p.evaluate(()=>$('guideData').textContent.includes('同网协作')));
  await p.fill('#guideSearch','<img src=x>');
  assert.equal(await p.locator('#guideDialog img').count(),0);
  await p.keyboard.press('Escape');
  assert(await p.evaluate(()=>!letterGuide.active&&document.activeElement===$('guideButton')));
  assert.deepEqual(await paper(),sheets);
  await p.emulateMedia({colorScheme:'light'});await theme('light');
  assert.deepEqual(await paper(),sheets);
  await p.click('#appearance');await p.click('#themeMenu [data-theme=dark]');
  await p.reload();await ready();await theme('dark');
  await p.click('#appearance');await p.keyboard.press('Escape');assert(await p.isHidden('#themeMenu'));
  await p.click('#appearance');await p.click('#themeMenu [data-theme=system]');await theme('light');
  await p.fill('#body','核对原稿');await p.locator('#body').selectText();await p.click('#formatRed');
  await p.fill('#seq','042');await p.fill('#numberYear','2024');await p.fill('#date','2025-03-10');
  const paste=async(raw)=>{await p.click('#letterPaste');await p.fill('#rawLetter',raw)};
  await paste('工作联系函\n主题：关于巡查的函\n致：示例单位\n请复核现场。\n请予协调。\n示例有限公司\n测试分公司\n2025年3月11日');
  assert.match(await p.innerText('#parsedLetter'),/巡查/);
  await p.click('#fillLetter');await ready();
  const d=await p.evaluate(()=>getDraft());
  for(const [k,v] of Object.entries({subject:'关于巡查的函',to:'示例单位',body:'请复核现场。',closing:'请予协调。',org:'示例有限公司',branch:'测试分公司',date:'2025-03-10',signDate:'2025-03-11',sync:false,seq:'042',numberYear:'2024'}))assert.equal(d[k],v,k);
  assert(!d.marks);assert.equal(await p.inputValue('#rawLetter'),'');
  await paste('请复核现场。\n示例有限公司\n测试分公司\n示例客户服务中心\n2025年3月11日');
  assert(await p.isDisabled('#fillLetter'));await p.keyboard.press('Escape');
  await p.click('#fresh');await ready();assert.equal(await p.inputValue('#rawLetter'),'');
  await p.locator('#more > summary').click();
  await p.selectOption('#letterCenter','紫境雅苑客户服务中心');await ready();
  assert.equal(await p.inputValue('#branch'),'');
  assert.equal(await p.inputValue('#org'),'紫境雅苑客户服务中心');
  await p.keyboard.press('Control+k');await p.fill('#typeFilter','授权委托书');
  await p.getByRole('button',{name:'授权委托书',exact:true}).click();
  assert.equal(await p.evaluate(()=>projectUI.kind),'授权委托书');
  await p.evaluate(()=>projectUI.choose('项目合同'));await p.click('#jumpToggle');
  assert(await p.locator('#jumpMenu button').count()>3);await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');
  assert(await p.isHidden('#jumpMenu'));
  for(const name of ['工作联系函','项目合同','户内整改日报','电梯保养通知','突发事件处理记录表']){
   await p.evaluate(name=>projectUI.choose(name),name);
   for(const width of [1536,1280,1121,1120,1024,900,768,761,760,390,320]){
    await p.setViewportSize({width,height:840});await ready();
    const issues=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('.top,#formatBar,.heading,.editor,.tool,.status,.footerTools')].filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.scrollWidth,el.clientWidth]));
    assert.deepEqual(issues,[],name+' '+width+' '+JSON.stringify(issues));
   }
  }
  await p.keyboard.press('Control+k');await p.fill('#typeFilter','会议纪要');await p.keyboard.press('Escape');
  assert.deepEqual(errors,[]);console.log('Offline desktop, theme persistence, keyboard search, paste, project identity, 55 viewport checks passed');
  // An AppKit runner can clamp its window to the virtual display. Exercise
  // the actual packaged stylesheet on both sides of the 810px breakpoint.
  if(process.argv[4]){
   const mac=await browser.newPage({offline:true,colorScheme:'dark'});
   mac.on('pageerror',e=>errors.push(e.message));
   assert.equal(await p.evaluate(()=>document.documentElement.classList.contains('macOffice')),false);
   await mac.addInitScript(()=>{
    window.webkit={messageHandlers:{letterDesktop:{postMessage(){}}}};
    const load=document.fonts.load.bind(document.fonts);
    window.initialFaces=[];
    document.fonts.load=(name,...args)=>{
     if(!document.body&&document.documentElement.classList.contains('macOffice'))window.initialFaces.push(name);
     return load(name,...args);
    };
   });
   await mac.goto(pathToFileURL(process.argv[4]).href+'#editor');
   assert.deepEqual(await mac.evaluate(()=>window.initialFaces),['14px "Letter Song"','14px "Letter Fang"']);
   // A native view change, scroll and resize burst must fit the final
   // geometry once, including an immediate fit requested before the frame.
   const burst=await mac.evaluate(async()=>{
    const tick=()=>new Promise(requestAnimationFrame);
    await songReady;await document.fonts.ready;await tick();await tick();
    const original=zoom,paper=$('sheets').innerHTML;
    let fits=0;
    zoom=(...args)=>{fits++;return original(...args)};
    const aligned=()=>{
     const desk=$('desk'),page=document.querySelector('.paper');
     const avail=desk.clientWidth-parseFloat(getComputedStyle(desk).paddingLeft)*2-2;
     const factor=Math.min(1.14,avail/page.offsetWidth);
     return Math.abs(Number($('sheets').style.getPropertyValue('--paper-scale'))-factor)<1e-8;
    };
    try{
     const send=()=>{
      macWorkspace('view','toggle');
      $('desk').dispatchEvent(new Event('scroll'));
      window.dispatchEvent(new Event('resize'));
     };
     send();await tick();await tick();
     const wide=[fits,aligned(),document.documentElement.classList.contains('macPaperOnly')];
     fits=0;send();$('fit').click();
     const immediate=aligned();
     await tick();await tick();
     return [...wide,fits,immediate,aligned(),document.documentElement.classList.contains('macPaperOnly'),
      paper===$('sheets').innerHTML];
    }finally{zoom=original}
   });
   assert.deepEqual(burst,[1,true,true,1,true,true,false,true]);
   await mac.evaluate(()=>{projectUI.choose('工程维改工作报告')});
   for(const height of [625,796,810,811,960]){
    await mac.setViewportSize({width:1198,height});
    const state=await mac.evaluate(async()=>{
     await new Promise(requestAnimationFrame);
     await new Promise(requestAnimationFrame);
     const box=s=>document.querySelector(s).getBoundingClientRect();
     return [projectUI.kind,innerHeight,box('.top').height,...['main','.byline','.view','#draftFooter'].map(s=>Math.round(innerHeight-box(s).bottom))];
    });
    assert.deepEqual(state,['工程维改工作报告',height,0,0,0,0,0],'Mac viewport '+JSON.stringify(state));
    console.log('Mac compiled layout, height and gaps',state.join(' '));
   }
   assert.deepEqual(errors,[]);
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
