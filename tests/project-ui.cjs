// Offline browser integration, including data from an Office clipboard and DOCX round trips.
'use strict';
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'project-ui-'));
 const browser=await chromium.launch({channel:process.argv[3]||'msedge',headless:true});
 try{
  const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1400,height:890}});
  const errors=[],network=[],messages=[];let accept=true;
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  p.on('dialog',d=>{messages.push(d.message());return accept?d.accept():d.dismiss()});
  p.setDefaultTimeout(10000);
  await p.goto(pathToFileURL(process.argv[2]).href);
  const ready=()=>p.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame)});
  const select=async name=>{await p.locator('#quickTypes').getByRole('button',{name,exact:true}).click();await ready()};
  const draft=()=>p.evaluate(()=>projectUI.get());
  const text=()=>p.textContent('#sheets');
  const check=async()=>{
   const r=await p.evaluate(()=>[!!projectUI.check(),$('report').textContent]);assert(r[0],r[1]);
  };
  const save=async(id,file)=>{
   const dw=p.waitForEvent('download');await p.click(id);
   const downloaded=await dw,where=path.join(dir,file);
   await downloaded.saveAs(where);return where;
  };
  const loadDoc=async files=>{
   await p.setInputFiles('#pickWord',files);
   await p.waitForFunction(()=>!$('importWord').disabled&&!$('wordPanel').hidden);
  };
  const toForm=async kind=>{
   assert.match(await p.innerText('#toForm'),new RegExp(kind));
   await p.click('#toForm');
   assert(await p.isHidden('#wordPanel'),await p.innerText('#flash'));
   await ready();
  };
  const noEmbed=async()=>{if(!await p.locator('#projectOptions').evaluate(n=>n.open))await p.click('#projectOptions summary');await p.uncheck('[data-doc=embed]')};
  await ready();
  // Tiny fixtures expose a wrong face without depending on any installed fonts.
  // Exercise retries and concurrent exports both with and without deflate support.
  for(const stored of [false,true]){
   const result=await p.evaluate(async stored=>{
    const previous=window.CompressionStream;
    if(stored)window.CompressionStream=undefined;
    try{
     const calls=[0,0],face=n=>new Uint8Array(128).fill(n);
     const writer=makeDocx(letterTools,{extra:[],projectWriter:writeProject,readFont:async i=>{
      if(++calls[i]===1&&i===0)throw Error('test read failure');
      return face(i+1);
     }});
     const {m}=projectDocs.prepare({...projectDocs.blank('公告'),issuer:'单位',title:'公告',body:'测试'});
     try{await writer(m);throw Error('expected failure')}catch(e){if(e.message!=='test read failure')throw e}
     const inspect=async source=>{
      const file=new File([await writer(m,source)],'font.docx');
      const pkg=await wordArchive.open(file);
      return [1,2].map(i=>pkg.read('word/fonts/font'+i+'.odttf')[40]);
     };
     const a=face(9),b=face(7);
     const members=await Promise.all([null,null,a,b].map(inspect));
     members.push(await inspect(b),await inspect(null));
     return {calls,members,unchanged:a.every(x=>x===9)&&b.every(x=>x===7)};
    }finally{window.CompressionStream=previous}
   },stored);
   assert.deepEqual(result,{calls:[2,2],members:[[1,2],[1,2],[1,9],[1,7],[1,7],[1,2]],unchanged:true});
  }
  await p.fill('#subject','联系函仍在本机');
  assert.equal(await p.locator('#quickTypes button').count(),7);
  await select('温馨提示');
  await p.click('#parseDraft');
  await p.fill('#pasteText','关于外窗的温馨提示\n尊敬的各位业主：\n请核对设计文件。\n材料要求\n型材：示例 1.8mm。\n玻璃：示例 6+12A+6 Low-E。\n感谢您的理解！\n示例客户服务中心');
  await p.click('#fillText');await ready();
  let d=await draft();
  assert.equal(d.showDate,false);assert.match(d.body,/## 材料要求/);
  assert.equal(d.closing,'感谢您的理解！');assert.equal(d.issuer,'示例客户服务中心');
  assert.ok(!(await text()).includes('##'));assert.match(await text(),/6\+12A\+6 Low-E/);
  await check();await noEmbed();const warm=await save('#export','warm.docx');
  await select('公告');await p.fill('#docTitle','关于保养的公告');await p.fill('#docBody','甲 & 乙 <测试>');await p.fill('#docIssuer','示例中心');
  await p.selectOption('#docStandard','official');await check();
  await p.selectOption('#docStandard','custom');await p.fill('[data-doc=leading]','14');
  assert.equal(await p.evaluate(()=>projectUI.check()),null);
  await p.fill('[data-doc=leading]','25');await check();
  await p.click('#profiles summary');await p.fill('#projectAlias','示例');await p.fill('#projectOrg','测试服务中心');
  await p.click('#saveProfile');await p.click('#useProfile');assert.equal((await draft()).issuer,'测试服务中心');
  await select('对外通知');await p.fill('#docTitle','通知');await p.fill('#docBody','现场信息');
  await p.click('#chooseType');await p.fill('#typeFilter','授权委托书');await p.click('#typeList button');
  assert.equal((await draft()).kind,'授权委托书');
  await select('工作联系函');assert.equal(await p.inputValue('#subject'),'联系函仍在本机');
  await select('会议纪要');
  await p.fill('#docTitle','示例项目会议');await p.fill('#meetDate','2024-02-29');await p.fill('#docBody','核对台账。');
  await p.click('#meetingEnd summary');await p.fill('[data-doc=confirmation]','请现场核对。');
  await p.selectOption('[data-doc=box]','large');
  await p.click('#gridDetails summary');await p.click('#newRow');
  await p.locator('#gridRows input').first().evaluate(el=>{
   const cb=new DataTransfer();
   cb.setData('text/plain', Array.from({length:56},(_,i)=>'事项'+(i+1)+'\t部门甲\t待确认').join('\r\n'));
   el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:cb,bubbles:true,cancelable:true}));
  });
  await ready();await check();d=await draft();
  assert.equal(d.rows.length,56);assert.equal(d.date,'2024-02-29');
  assert.match(await text(),/星期四/);
  const count=await p.locator('.paper').count();assert(count>=3);
  assert.equal(await p.locator('.recordHead').count(),count);
  assert.equal(await p.locator('#sheets .grid tr:not(:first-child)').count(),56);
  assert(await p.locator('#sheets .grid tr:first-child').count()>=2);
  assert.equal(await p.locator('.paper:last-child .docSignBox').count(),1);
  assert.equal(await p.evaluate(async()=>{const n=await beginPDF();finishPDF(true);return n}),count);
  const pdf=await p.pdf({format:'A4',printBackground:true,preferCSSPageSize:true});
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,count);
  await noEmbed();
  const mFile=await save('#export','20240503.docx'),json=await save('#save','20240503.草稿.json');
  await p.setInputFiles('#load',json);await p.waitForFunction(()=>$('report').textContent.includes('会议日期'));
  await loadDoc(mFile);assert.match(await p.innerText('#diagnostics'),/文件名日期/);
  await toForm('纪要');d=await draft();assert.equal(d.rows.length,56);assert.equal(d.box,'large');
  assert.equal(d.confirmation,'请现场核对。');assert.equal(d.date,'2024-02-29');
  await select('整改通知书');await p.fill('[data-rect=room]','2-305');await p.fill('[data-rect=serial]','24');
  await p.fill('#docIssuer','示例物业服务中心');await p.fill('#docBody','检查记录所列现场情况。');
  assert.equal(await p.evaluate(()=>projectUI.check()),null);
  await p.fill('[data-rect=actions]','按确认内容逐项处理。');await p.fill('[data-rect=reply]','收到后反馈。');
  await p.fill('[data-rect=due]','按书面约定。');await p.selectOption('[data-rect=receipt]','both');
  await p.check('[data-rect=log]');await ready();await check();
  assert.match(await text(),/第0024号/);assert.match(await text(),/致：2栋305室/);assert.match(await text(),/送达方式/);
  assert.equal(await p.locator('.paper:last-child .docReceipt').count(),1);
  const beforeBlank=await draft();await save('#blankForm','empty.docx');assert.deepEqual(await draft(),beforeBlank);
  await noEmbed();const rFile=await save('#export','r1.docx'),rCopy=path.join(dir,'r2.docx');await fs.copyFile(rFile,rCopy);
  await loadDoc([rFile,rCopy]);await p.click('#batchCheck');await p.waitForFunction(()=>!$('batchCheck').disabled);
  assert.match(await p.innerText('#batchResults'),/相同编号/);
  await toForm('整改通知书');d=await draft();assert.equal(d.rect.receipt,'both');assert(d.rect.log);
  await select('工程维改工作报告');await p.fill('#jobProject','样本');await p.fill('#jobDate','2024-03-01');
  assert.equal((await draft()).title,'样本工程维改工作报告');
  for(let i=0;i<3;i++){
   const row=p.locator('.jobArea').nth(i);
   await row.locator('[data-area=total]').fill(String(3+i));await row.locator('[data-area=closed]').fill('2');
   await row.locator('[data-area=progress]').fill('编号：本周进展\n> 补充\n复查：项目资料');
  }
  await p.fill('#docBody','需协调事项：甲\n进场安排：乙');await ready();await check();
  assert.match(await text(),/累计12项，已完成整改闭环销项6项，整体缺陷整改闭环率50.0%/);
  assert.equal(await p.locator('#sheets [data-seq]').count(),8);
  await p.locator('[data-area=closed]').first().fill('4');assert.equal(await p.evaluate(()=>projectUI.check()),null);
  await p.locator('[data-area=closed]').first().fill('2');await noEmbed();
  const job=await save('#export','20240304.docx');await loadDoc(job);
  assert.match(await p.textContent('#diagnostics'),/统计截止日/);await toForm('工程维改工作报告');
  d=await draft();assert.equal(d.job.areas.length,3);assert.equal(d.job.areas[2].progress,'编号：本周进展\n> 补充\n复查：项目资料');
  await p.locator('[data-area=closed]').first().fill('1');await ready();
  assert.equal((await draft()).job.keepSource,false);assert.match(await text(),/41.7%/);
  await p.click('#nextIssue');d=await draft();assert.equal(d.job.areas[0].total,'');assert.equal(d.job.areas[1].progress,'');
  assert.equal(d.job.project,'样本');assert(!d.body&&!d.job.source);
  await p.click('#addArea');assert.equal((await draft()).job.areas.length,4);
  await p.locator('.jobArea button').last().click();assert.equal((await draft()).job.areas.length,3);
  await loadDoc(warm);await toForm('温馨提示');assert.equal((await draft()).showDate,false);
  await p.fill('#docBody','保留此草稿');await p.reload();await ready();
  assert.equal((await draft()).body,'保留此草稿');
  for(const width of [1000,860,768,390]){
   await p.setViewportSize({width,height:830});
   for(const name of ['会议纪要','温馨提示','整改通知书','工程维改工作报告']){
    await select(name);
    assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('#quickTypes button,#docEditor,.editor')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.id||n.className)),[],width+' '+name);
   }
  }
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  console.log('Offline template switching, profiles, DOCX round-trip, printable A4, signatures, batch and progress controls OK');
 }finally{await browser.close();await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
