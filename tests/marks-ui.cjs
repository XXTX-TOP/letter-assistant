// Offline, an isolated browser profile. All data here is synthetic.
'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
(async()=>{
 const keep=process.env.FORMAT_QA,dir=keep||await fs.mkdtemp(path.join(os.tmpdir(),'letter-format-'));
 if(keep)await fs.mkdir(dir,{recursive:true});
 const browser=await chromium.launch({channel:process.argv[3]||'msedge',headless:true});
 try{
  const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:940}});
  const errors=[],network=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  p.on('dialog',d=>d.accept());
  p.setDefaultTimeout(8500);
  const ready=()=>p.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)});
  const body='请核对现场，核对现场后反馈。\n请勿遗漏。';
  const select=async(selector,a,b)=>p.locator(selector).evaluate((el,[from,to])=>{el.focus();el.setSelectionRange(from,to)},[a,b]);
  const red=async()=>{await p.click('#formatRed');await ready()};
  const marks=()=>p.evaluate(()=>(projectUI.active?projectUI.get():getDraft()).marks);
  const render=async(n=1)=>{
   await ready();
   const values=await p.locator('#sheets .textMark').evaluateAll(els=>els.map(s=>{
    const css=getComputedStyle(s);return [s.textContent,css.fontWeight,css.textDecorationLine,css.color];
   }));
   assert.equal(values.length,n,JSON.stringify(values));return values;
  };
  const save=async(id,name)=>{
   const download=p.waitForEvent('download');await p.click(id);
   const where=path.join(dir,name);await (await download).saveAs(where);return where;
  };
  const shot=async name=>{if(keep){await p.screenshot({path:path.join(dir,name+'.png')})}};
  await p.goto(pathToFileURL(process.argv[2]).href+'#editor');await ready();
  await p.fill('#subject','关于现场复核的函');await p.fill('#to','示例单位');await p.fill('#body',body);
  await select('#body',6,10);await p.click('#formatBold');await p.click('#formatUnderline');await red();
  const expected=['核对现场','700','underline','rgb(255, 0, 0)'];
  assert.deepEqual(await render(),[expected]);
  assert.deepEqual(await marks(),{body:[[6,10,3,'FF0000']]});
  await shot('letter');
  await p.keyboard.press('Control+u');assert.deepEqual(await marks(),{body:[[6,10,1,'FF0000']]});
  await p.keyboard.press('Control+z');assert.deepEqual(await render(),[expected]);
  await p.keyboard.press('Meta+b');assert.deepEqual(await marks(),{body:[[6,10,2,'FF0000']]});
  await p.keyboard.press('Control+b');
  await select('#body',7,9);await p.click('#formatBar [data-color="0000FF"]');
  assert.deepEqual((await render(3)).map(a=>a[0]),['核','对现','场']);
  await p.click('#formatClear');
  assert.deepEqual(await marks(),{body:[[6,7,3,'FF0000'],[9,10,3,'FF0000']]});
  await p.keyboard.press('Control+z');
  await p.locator('#formatColor').evaluate(el=>{el.value='#157851';el.dispatchEvent(new Event('change'))});
  assert.equal((await marks()).body[1][3],'157851');
  await select('#body',6,10);await red();
  await select('#body',0,0);await p.keyboard.insertText('再次');
  assert.deepEqual(await marks(),{body:[[8,12,3,'FF0000']]});
  await select('#body',0,2);await p.keyboard.press('Backspace');
  assert.deepEqual(await render(),[expected]);
  const draft=await save('#save','letter.json'),file=await save('#export','marked.docx');
  assert.deepEqual(JSON.parse(await fs.readFile(draft,'utf8')).marks,{body:[[6,10,3,'FF0000']]});
  await p.reload();await ready();assert.deepEqual(await render(),[expected]);
  await select('#body',6,10);await p.click('#formatClear');assert.equal(await marks(),undefined);
  await p.setInputFiles('#load',draft);await p.waitForSelector('#sheets .textMark');assert.deepEqual(await render(),[expected]);
  await p.setInputFiles('#pickWord',file);await p.waitForSelector('#wordPanel:not([hidden])');
  const src=await p.evaluate(()=>[...document.querySelectorAll('#sourceList textarea')].find(t=>t.value.includes('核对现场后')).id);
  await select('#'+src,6,10);await p.click('#formatUnderline');
  await select('#'+src,1,5);await p.keyboard.press('Control+u');await p.click('#formatBold');await red();
  await shot('original');
  const copy=await save('#saveWord','revised.docx');
  await p.evaluate(()=>{const el=document.createElement('input');el.type='file';el.id='qaOpen';el.hidden=true;document.body.append(el)});
  const verify=async name=>{
   await p.setInputFiles('#qaOpen',name);
   return p.evaluate(async()=>{
   const m=await wordSource.open($('qaOpen').files[0]);
   const f=m.fields.find(t=>t.value.startsWith('请核对现场，'));
   return f.units.map(u=>[u.original,u.style.bold,u.style.underline,u.style.color]);
   });
  };
  assert.deepEqual(await verify(file),[['请核对现场，',false,false,'000000'],['核对现场',true,true,'FF0000'],['后反馈。',false,false,'000000']]);
  const parts=await verify(copy);
  assert.deepEqual(parts.filter(a=>a[0]==='核对现场'),[['核对现场',true,true,'FF0000'],['核对现场',true,false,'FF0000']]);
  await p.click('#backDraft');
  // Check typing mode, including typing after a styling command at the caret.
  await select('#body',body.length,body.length);await p.click('#formatUnderline');await p.keyboard.insertText('特别提示');
  assert.deepEqual((await marks()).body.at(-1),[body.length,body.length+4,2,'']);
  await p.keyboard.press('Control+u');await p.keyboard.insertText('。');
  assert.deepEqual((await marks()).body.at(-1),[body.length,body.length+4,2,'']);
  const choose=async name=>{if(await p.isVisible('#railShow'))await p.click('#railShow');await p.locator('#quickTypes').getByRole('button',{name,exact:true}).click();await ready()};
  await choose('公告');assert.equal(await marks(),undefined);await p.fill('#docBody',body);
  await select('#docBody',6,10);await p.keyboard.press('Meta+u');await p.click('#formatBold');await red();
  assert.deepEqual(await render(),[expected]);
  await choose('工作报事单');await p.fill('[data-sheet=issue]','门锁松动');await select('[data-sheet=issue]',2,4);await red();
  assert.equal((await render())[0][0],'松动');await shot('ticket');
  await choose('突发事件处理记录表');await p.fill('[data-sheet=summary]',body);await select('[data-sheet=summary]',6,10);
  await p.click('#formatUnderline');await p.click('#formatBold');await red();assert.deepEqual(await render(),[expected]);
  await shot('incident');
  await choose('项目合同');await p.fill('[data-ct=project]','示例项目');await select('[data-ct=project]',0,2);await red();
  assert.deepEqual(await marks(),{'contract.project':[[0,2,0,'FF0000']]});
  assert((await p.locator('#sheets .textMark').count())>=2);await shot('contract');
  await choose('工程管理表单');await p.fill('[data-sheet=content]',body.split('\n')[0]);await select('[data-sheet=content]',6,10);
  await p.click('#formatUnderline');await red();assert.equal((await render())[0][0],'核对现场');
  await shot('engineering');
  await choose('公告');assert.deepEqual(await render(),[expected]);
  for(const w of [360,390,760,768,1060,1280,1440]){
   await p.setViewportSize({width:w,height:890});await ready();
   const ok=await p.evaluate(()=>{const b=$('formatBar');return b.scrollWidth<=b.clientWidth+1&&b.getBoundingClientRect().right<=innerWidth+1});
   assert(ok,'format bar overflow at '+w);
   if([390,768,1060,1440].includes(w)){
    const issues=await p.evaluate(()=>{
     const issues=[],bar=$('formatBar'),previous=letterAppLocale.get().ui;
     for(const ui of ['pt-MO','en-GB','en-US','en-SG','zh-Hant-HK','zh-Hant-MO','zh-Hant-TW','zh-Hans-CN']){
      letterAppLocale.setUI(ui);
      if(letterAppLocale.get().ui!==ui)issues.push([ui,'language did not switch']);
      const tool=document.querySelector('.view>.tool');
      if(tool?.offsetWidth){
       const box=tool.getBoundingClientRect(),navs=tool.querySelectorAll('.navs');
       if(tool.scrollWidth>tool.clientWidth+1||navs[0].getBoundingClientRect().right>navs[1].getBoundingClientRect().left+1)
        issues.push([ui,'preview toolbar']);
       for(const el of tool.querySelectorAll('.navs>*')){
        if(!el.offsetWidth)continue;
        const rect=el.getBoundingClientRect();
        if(rect.top<box.top-1||rect.bottom>box.bottom+1||rect.left<box.left-1||rect.right>box.right+1||
          el.scrollWidth>el.clientWidth+1||el.scrollHeight>el.clientHeight+1)
         issues.push([ui,el.id||el.className,el.scrollWidth,el.clientWidth,el.scrollHeight,el.clientHeight]);
       }
      }
      if(bar.scrollWidth>bar.clientWidth+1)issues.push([ui,'bar']);
      for(const el of bar.querySelectorAll(':scope>button,:scope>label')){
       if(!el.offsetWidth)continue;
       if(el.scrollWidth>el.clientWidth+1||!(el.getAttribute('aria-label')||el.title||el.innerText.trim()))
        issues.push([ui,el.id||el.title,el.scrollWidth,el.clientWidth]);
      }
     }
     letterAppLocale.setUI(previous);
     return issues;
    });
    assert.deepEqual(issues,[],'localized control overflow or missing label at '+w);
   }
  }
  assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  console.log('Formatting, editing, keyboard shortcuts, ranges, typing, draft reopen, original Word, templates, 7 widths and offline use OK');
 }finally{await browser.close();if(!keep)await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
