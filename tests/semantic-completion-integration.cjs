'use strict';
// Run only on a combined shared-controller + semantic-provider checkout.
// The isolated cloud fixture is explicitly selected; otherwise hosted-only.
const cloud=process.argv[3]==='cloud-chromium';
if(!cloud)require('./hosted-only.cjs');
const assert=require('node:assert/strict'),{chromium}=require('playwright-core'),{pathToFileURL}=require('node:url'),path=require('node:path');
async function assertSuggestion(panel,expected){
 await panel.waitFor({state:'visible'});
 // Read the visible suggestion in one frame. A correct hidden label cannot
 // stand in for a missing or stale overlay, or for a different alternative.
 const shown=await panel.evaluate(el=>{
  const label=el.querySelector('.letterCompletionText');
  const overlay=el.ownerDocument.querySelector('.letterCompletionGhost');
  function visibleText(node){
   const rect=node?.getBoundingClientRect();
   // The accessible label in ghost mode is clipped to a 1px square.
   if(!rect||rect.width<=1||rect.height<=1)return null;
   const style=getComputedStyle(node);
   return style.visibility==='visible'&&Number(style.opacity)>0?node.textContent:null;
  }
  return {source:el.dataset.candidateSource,mode:el.dataset.presentation,
   label:label.textContent,strip:visibleText(label),ghost:visibleText(overlay)};
 });
 assert.equal(shown.source,'semantic');
 assert.ok(shown.mode==='ghost'||shown.mode==='strip');
 assert.equal(shown.label,'本地 AI 建议：'+expected);
 assert.equal(shown.ghost,shown.mode==='ghost'?expected:null);
 assert.equal(shown.strip,shown.mode==='strip'?shown.label:null);
}
(async()=>{
 const browser=await chromium.launch(cloud?{executablePath:process.env.LETTER_CLOUD_CHROMIUM,headless:true,args:['--no-sandbox']}:{channel:process.argv[3]||'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1420,height:960}});
  let downloads=0,network=0;const errors=[];
  page.on('download',()=>downloads++);page.on('request',r=>{if(/^https?:/.test(r.url()))network++});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(process.argv[2])).href+'#editor');
  await page.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame)});
  await page.evaluate(()=>{
   projectUI.choose('工作联系函');
   window.semanticCalls=[];
   window.webkit={messageHandlers:{letterSemantic:{postMessage(m){
    if(m.action==='cancel'){semanticCalls.push({m});return Promise.resolve(true)}
    return new Promise(resolve=>semanticCalls.push({m,resolve}))
   }}}};
  });
  const body=page.locator('#body'),ghost=page.locator('#body+.letterCompletion');
  const type=async(text)=>{await body.fill('');await body.focus();await page.keyboard.insertText(text)};
  // Default off. No semantic inference or suggestion.
  await type('关于事项，');await page.waitForTimeout(750);
  assert.equal(await page.evaluate(()=>semanticCalls.length),0);
  assert(!(await ghost.isVisible()));
  await page.evaluate(()=>letterSemanticCompletion.setReady(true));
  assert.equal(await page.evaluate(()=>letterCompletion.registerProvider({enabled:()=>true,suggest:()=>Promise.resolve('不应注册。')})),false,'native owns exactly one slot');
  await type('关于项目事项，');
  assert.equal(await page.evaluate(()=>letterCompletion.localDelay),0);
  await page.waitForFunction(()=>semanticCalls.length===1);
  const request=await page.evaluate(()=>semanticCalls[0].m);
  assert.deepEqual(Object.keys(request).sort(),['action','id','kind','prefix']);
  assert.equal(request.prefix,'关于项目事项，');assert.equal(request.kind,'工作联系函');
  assert.equal(await body.inputValue(),'关于项目事项，');
  await page.evaluate(()=>semanticCalls[0].resolve('请协助核实。'));
  await assertSuggestion(ghost,'请协助核实。');
  assert.equal(await body.inputValue(),'关于项目事项，');
  await page.keyboard.press('Tab');
  assert.equal(await body.inputValue(),'关于项目事项，请协助核实。');
  await page.waitForFunction(()=>$('sheets').textContent.includes('关于项目事项，请协助核实。'));
  await page.keyboard.press('Control+z');assert.equal(await body.inputValue(),'关于项目事项，');
  // Stale inference cancelled by another committed input.
  await type('有关工作事项，');await page.waitForFunction(()=>semanticCalls.filter(c=>c.m.action==='suggest').length===2);
  const stale=await page.evaluate(()=>semanticCalls.filter(c=>c.m.action==='suggest').at(-1).m.id);
  await page.keyboard.insertText('仍需');
  await page.waitForFunction(id=>semanticCalls.some(c=>c.m.action==='cancel'&&c.m.id===id),stale);
  await page.evaluate(id=>semanticCalls.find(c=>c.m.id===id&&c.m.action==='suggest').resolve('请予指导。'),stale);
  assert(!(await ghost.isVisible()));
  await page.waitForFunction(()=>semanticCalls.some(c=>c.m.action==='suggest'&&c.m.prefix==='有关工作事项，仍需'));
  // Opening IME composition cancels and must not issue a new request.
  const before=await page.evaluate(()=>semanticCalls.filter(c=>c.m.action==='suggest').length);
  await page.evaluate(()=>{
   const el=$('body');el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
   el.value='marked-pinyin';el.setSelectionRange(el.value.length,el.value.length);
   el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,inputType:'insertCompositionText'}))
  });
  await page.waitForTimeout(750);assert.equal(await page.evaluate(()=>semanticCalls.filter(c=>c.m.action==='suggest').length),before);
  await page.evaluate(()=>{
   const el=$('body');el.value='有关项目事项，';el.setSelectionRange(el.value.length,el.value.length);
   el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'有关项目事项，'}));
  });
  await page.waitForFunction(n=>semanticCalls.filter(c=>c.m.action==='suggest').length>n,before);
  await page.evaluate(()=>semanticCalls.filter(c=>c.resolve).at(-1).resolve('请及时反馈相关情况。'));
  await assertSuggestion(ghost,'请及时反馈相关情况。');
  await page.evaluate(()=>letterSemanticCompletion.setReady(false));
  assert(!(await ghost.isVisible()));assert.equal(await body.inputValue(),'有关项目事项，');
  // Private marker and numeric prefix never transit the bridge.
  await page.evaluate(()=>letterSemanticCompletion.setReady(true));
  const privacyBefore=await page.evaluate(()=>semanticCalls.filter(c=>c.m.action==='suggest').length);
  for(const value of ['关于2026年事项，','关于房号有关事项，','账号待核实，','密钥待核实。\n关于项目事项，']){
   await type(value);await page.waitForTimeout(750);
  }
  assert.equal(await page.evaluate(()=>semanticCalls.filter(c=>c.m.action==='suggest').length),privacyBefore);
  // Combined controller must use only the last committed 240 left units,
  // even when the active line is in middle of the document.
  const prior='现场发现渗漏，排水情况需要检查。';
  const current='有关事项，建议考虑';
  const right='右侧内容不得交给语义桥。';
  const beforeContext=await page.evaluate(()=>semanticCalls.filter(c=>c.m.action==='suggest').length);
  await body.fill(prior+'\n'+current+'\n'+right);await body.focus();
  await page.evaluate(({prior,current})=>{
    const el=$('body'),p=prior.length+1+current.length;
    el.setSelectionRange(p,p);
    el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'虑'}));
  },{prior,current});
  await page.waitForFunction(n=>semanticCalls.filter(c=>c.m.action==='suggest').length>n,beforeContext);
  const contextual=await page.evaluate(()=>semanticCalls.filter(c=>c.m.action==='suggest').at(-1).m);
  assert.equal(contextual.prefix,current);assert(contextual.recent.includes('渗漏'));assert(!JSON.stringify(contextual).includes(right));
  await page.evaluate(()=>semanticCalls.filter(c=>c.resolve).at(-1).resolve('核实排水情况。'));
  await assertSuggestion(ghost,'核实排水情况。');
  assert.equal(await body.inputValue(),prior+'\n'+current+'\n'+right);
  await page.keyboard.press('Tab');
  assert.equal(await body.inputValue(),prior+'\n'+current+'核实排水情况。\n'+right);
  await page.waitForFunction(prefix=>$('sheets').textContent.includes(prefix+'核实排水情况。'),current);
  const noPrivate=await page.evaluate(()=>semanticCalls.filter(c=>c.m.action==='suggest').length);
  await type('房号待核实。\n'+current);await page.waitForTimeout(800);
  assert.equal(await page.evaluate(()=>semanticCalls.filter(c=>c.m.action==='suggest').length),noPrivate);
  assert.deepEqual(errors,[]);assert.equal(downloads,0);assert.equal(network,0);
  // Portable page: no native bridge at startup, the original integration
  // can register its single provider. A late native bridge cannot steal it.
  const portable=await browser.newPage({offline:true,viewport:{width:1420,height:960}});
  const portableErrors=[];let portableNetwork=0;
  portable.on('pageerror',e=>portableErrors.push(e.message));portable.on('request',r=>{if(/^https?:/.test(r.url()))portableNetwork++});
  await portable.goto(pathToFileURL(path.resolve(process.argv[2])).href+'#editor');
  await portable.evaluate(async()=>{await songReady;await document.fonts.ready;projectUI.choose('工作联系函');
   window.foreignCalls=0;window.lateNativeCalls=0;
   letterSemanticCompletion.setReady(true); // absent bridge cannot acquire slot
   if(!letterCompletion.registerProvider({enabled:()=>true,suggest:()=>{foreignCalls++;return Promise.resolve('请协助核实。')}}))throw Error('portable provider slot reserved');
   window.webkit={messageHandlers:{letterSemantic:{postMessage(){lateNativeCalls++;return Promise.resolve('不应生成。')}}}};
   letterSemanticCompletion.setReady(false);letterSemanticCompletion.setReady(true);
  });
  const portableBody=portable.locator('#body'),portableHint=portable.locator('#body+.letterCompletion');
  await portableBody.fill('');await portableBody.focus();await portable.keyboard.insertText('关于项目事项，');
  assert.equal(await portable.evaluate(()=>letterCompletion.localDelay),0);
  await assertSuggestion(portableHint,'请协助核实。');
  assert.equal(await portable.evaluate(()=>foreignCalls),1);
  assert.equal(await portableBody.inputValue(),'关于项目事项，');assert.equal(await portable.evaluate(()=>foreignCalls),1);
  assert.equal(await portable.evaluate(()=>lateNativeCalls),0);assert.deepEqual(portableErrors,[]);assert.equal(portableNetwork,0);
  await portable.keyboard.press('Escape');assert(await portableHint.isHidden());
  for(const value of ['账号待核实，','密钥待核实。\n关于项目事项，']){
   await portableBody.fill('');await portableBody.focus();await portable.keyboard.insertText(value);
   await portable.waitForTimeout(750);assert(await portableHint.isHidden());
   assert.equal(await portable.evaluate(()=>foreignCalls),1);assert.equal(await portable.evaluate(()=>lateNativeCalls),0);
  }
  assert.deepEqual(portableErrors,[]);assert.equal(portableNetwork,0);await portable.close();
  console.log('PASS portable slot and late native bridge cannot replace existing provider');
  console.log('PASS integrated real editor: default off, no fixed idle, native bridge mock, ghost-only before Tab, actual preview+undo, stale/IME cancel, private prefix blocked');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
