// Offline browser integration, including data from an Office clipboard and DOCX round trips.
'use strict';
require('./hosted-only.cjs');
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
  await p.goto(pathToFileURL(process.argv[2]).href+'#editor');
  assert.deepEqual(await p.evaluate(()=>[$('requestCategory').options.length,document.documentElement.style.getPropertyValue('--record-mark')]),[0,'']);
  const ready=()=>p.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame)});
  const select=async name=>{if(await p.isVisible('#railShow'))await p.click('#railShow');await p.locator('#quickTypes').getByRole('button',{name,exact:true}).click();await ready()};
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
     const {m}=projectDocs.prepare({...projectDocs.blank('公告'),issuer:'单位',title:'公告',body:'测试',branding:false});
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
  assert.equal(await p.locator('#quickTypes button').count(),26);
  assert.equal(await p.locator('#quickTypes button').first().textContent(),'工作联系函');
  assert.equal(await p.locator('#quickTypes').getByRole('button',{name:'印发通知',exact:true}).evaluate(b=>b.previousElementSibling.textContent),'通知与提示');
  for(const label of ['承接查验及整改进度汇报','工程整改进度汇报（集团版）','项目合同','突发事件处理记录表','工作报事单','约谈记录表','考核单','警告通知书'])assert.equal(await p.locator('#quickTypes').getByRole('button',{name:label,exact:true}).count(),1);
  assert.equal(await p.innerText('footer .version'),'v'+require('../.codex-plugin/plugin.json').version);
  await select('温馨提示');
  await p.click('#parseDraft');
  await p.fill('#pasteText','关于外窗的温馨提示\n尊敬的各位业主：\n请核对设计文件。\n材料要求\n型材：示例 1.8mm。\n玻璃：示例 6+12A+6 Low-E。\n感谢您的理解！\n示例客户服务中心');
  await p.click('#fillText');await ready();
  let d=await draft();
  assert.equal(d.showDate,false);assert.match(d.body,/## 材料要求/);
  assert.equal(d.closing,'感谢您的理解！');assert.equal(d.issuer,'示例客户服务中心');
  assert.ok(!(await text()).includes('##'));assert.match(await text(),/6\+12A\+6 Low-E/);
  await check();await noEmbed();const warm=await save('#export','warm.docx');
  await select('公告');
  // A local body correction should not recreate the entire page, including
  // its two header logos. The complete layout remains the independent oracle.
  await p.evaluate(async()=>{
   const sheets=$('sheets'),check=(x,label)=>{if(!x)throw Error('notice: '+label)};
   const draft={...projectDocs.blank('公告'),title:'合成复核公告',body:Array.from({length:250},(_,i)=>'第'+(i+1)+'项现场复检记录。').join('\n')};
   const draw=(d,target)=>projectPreview.render(projectDocs.model(projectDocs.normalize(d)),target);
   const equal=(d,label)=>{
    draw(d,'docBody');
    const markup=sheets.innerHTML;
    resetMetrics();sheets.replaceChildren();draw(d);
    check(sheets.innerHTML===markup,label);
   };
   try{
    const long={...draft,body:'甲'.repeat(240)};
    resetMetrics();draw(long);await document.fonts.ready;resetMetrics();draw(long);
    const proof=verifyLineEdit;
    let hits=0;
    try{
     verifyLineEdit=(...args)=>{const ok=proof(...args);if(ok)hits++;return ok};
     equal({...long,body:'甲'.repeat(145)+'乙'+'甲'.repeat(94)},'actual visual line vs cold');
    }finally{verifyLineEdit=proof}
    check(hits===1,'notice missed measured line');
    resetMetrics();draw(draft);
    const rows=Array.from(sheets.querySelectorAll('.docP[data-offset]'));
    const frame=rows.at(-1).closest('.frame'),logos=Array.from(frame.querySelectorAll('.noticeMark'));
    const old=rows.at(-1).firstChild,html=textMarks.html,recount=countPages;
    let formatted=0,recounts=0;
    check(rows.length===250&&logos.length===2,'fixture');
    const next={...draft,body:draft.body.slice(0,-1)+'甲'};
    try{
     textMarks.html=(...args)=>{formatted++;return html(...args)};
     countPages=(...args)=>{recounts++;return recount(...args)};
     draw(next,'docBody');
    }finally{textMarks.html=html;countPages=recount}
    check(formatted===1&&recounts===1,'unnecessary text or page count recomputation');
    check(old.isConnected&&old.data.endsWith('甲')&&logos.every(el=>el.isConnected),'page replaced for one word');
    check(rows.every(el=>el.isConnected),'lost prior paragraphs');
    const snapshot=sheets.innerHTML;
    resetMetrics();sheets.replaceChildren();draw(next);check(sheets.innerHTML===snapshot,'last word reflow');
    const makeLogo=color=>{
     const c=document.createElement('canvas');c.width=96;c.height=32;
     const context=c.getContext('2d');context.fillStyle=color;context.fillRect(0,0,c.width,c.height);
     return {w:c.width,h:c.height,url:c.toDataURL('image/png')};
    };
    const left=makeLogo('#662211'),right=makeLogo('#114488');
    const custom={...draft,noticeLogos:{left,right},pageStyle:'total'};
    draw(custom,'docBody');
    const prior=Array.from(sheets.querySelectorAll('.noticeMark'));
    check(sheets.childElementCount>1&&prior.length===sheets.childElementCount*2,'two custom marks per page');
    const shared=noticeHeaders.get(sheets.firstElementChild);
    check(shared&&Array.from(sheets.children).every(f=>noticeHeaders.get(f)===shared&&!frameMarkup.get(f).includes(left.url)),
     'duplicate custom mark in cached page');
    const edit={...custom,body:next.body};
    draw(edit,'docBody');
    check(prior.every(el=>el.isConnected)&&noticeHeaders.get(sheets.lastElementChild)===shared,'changed header without a change');
    // An edit at the start moves every later UTF-16 offset. Keep the two
    // images per page, but validate every position through insert and undo
    // without clearing the cache between edits.
    const changed=Array.from(sheets.querySelectorAll('.docP[data-offset]'));
    const base=edit.body,first=base.slice(0,4)+'甲'+base.slice(4);
    const middle=first.replace('第126项','第126项新增');
    const samples=[],originalMarks={left:{...left},right:{...right}};
    for(const body of [first,middle,first,base]){
     formatted=0;
     try{
      textMarks.html=(...args)=>{formatted++;return html(...args)};
      draw({...edit,body},'docBody');
     }finally{textMarks.html=html}
     check(formatted===1,'unchanged rows reformatted '+formatted);
     check(prior.every(el=>el.isConnected),'replaced a mark after offset shift');
     let at=0;
     const lines=body.split('\n');
     check(changed.length===lines.length&&changed.every((el,i)=>{
      const ok=el.isConnected&&el.textContent===lines[i]&&el.dataset.offset===String(at);
      at+=lines[i].length+1;return ok;
     }),'stale text or offset after insert/delete');
     samples.push([body,sheets.innerHTML]);
    }
    // The same objects and dimensions can carry different pixels. Check the
    // actual URLs on every page after a logo swap, a removal and a re-enable.
    [left.url,right.url]=[right.url,left.url];
    draw(edit,'docBody');
    check(prior.every(el=>!el.isConnected),'stale photos on another page');
    check(Array.from(sheets.children).every(f=>{
     const pair=f.querySelectorAll('.noticeMark');
     return pair.length===2&&pair[0].src===left.url&&pair[1].src===right.url;
    }),'replaced same-size images');
    for(const [body,saved] of samples){
     // Compare against the original pixels, not the swap above.
     resetMetrics();sheets.replaceChildren();draw({...edit,noticeLogos:originalMarks,body});
     check(sheets.innerHTML===saved,'shifted pages differ from cold layout');
    }
    // Same page count is insufficient when a paragraph is split or its
    // text escapes, another paragraph changes or the footer changes.
    const escaped=base.replace('第2项','第2项 & <附注>').replace('第3项','第3项📝');
    equal({...edit,body:escaped},'escaped and multiple edits');
    equal({...edit,body:'增'+escaped,pageStyle:'single'},'shift across escapes and footer change');
    equal({...edit,body:'首段。\n'+'跨页段落'.repeat(635)+'\n尾段。'},'insert before a split');
    equal({...edit,body:'增首段。\n'+'跨页段落'.repeat(635)+'\n尾段。'},'shift across split');
    equal({...edit,branding:false},'remove stationery');
    check(!sheets.querySelector('.noticeMark')&&Array.from(sheets.children).every(f=>!noticeHeaders.has(f)),
     'cached logo survived unbranded edit');
    equal(edit,'re-enable both custom marks');
    equal({...edit,body:edit.body+'\n下一项。'.repeat(65)},'new pages and footer count');
    equal({...next,body:next.body.replace('第8项','第8项新增')},'offsets and checkpoints');
    equal({...draft,body:draft.body+'\n一、变更\n复查&补充<合成>'},'headings and entities');
    equal({...draft,body:'长段'.repeat(1480)+'\n末段'},'split paragraph');
    const short={...draft,body:'同步调整第一段。\n复查现场。'};
    equal(short,'long to short');
    equal({...short,body:short.body+'甲',noticeLogos:{left:'key',right:'none'}},'stationery with edit');
    check(sheets.querySelectorAll('.noticeMark').length===1,'previous logo');
    equal({...short,body:short.body+'乙',pageStyle:'single'},'footer with edit');
    equal({...short,body:short.body+'丙',standard:'custom',size:16,leading:30},'size and line height');
    equal({...short,marks:{body:[[0,2,1,'FF0000']]}},'red and bold');
    equal({...short,marks:{body:[[0,2,2,'0000FF']]}},'mark change');
    equal({...short,layout:'table',rows:[['待核','合成单位','复验']]},'table');
    equal({...short,kind:'温馨提示'},'switch kind');
    equal({...short,kind:'对外通知'},'external notice');
   }finally{resetMetrics();projectUI.render()}
  });
  // Hosted only. Discover templates at runtime, including future additions.
  // Exercise a native field when present, with a synthetic tail as a sentinel.
  // Compare page markup AND warnings with a fresh render of that exact input.
  const covered=await p.evaluate(async()=>{
   const sheets=$('sheets'),kinds=[];
   try{
    for(const [name,def] of projectDocs.catalog.items){
     if(def.privateLetter)continue; // Separate letter editor, covered in editor.cjs.
     const draft=projectDocs.normalize(projectDocs.blank(name));
     const model=projectDocs.model(draft);
     const tail={type:'p',field:'body',text:'复核甲',size:14,line:520,align:'both',indent:2,before:0,after:0};
     model.items.push(tail);
     resetMetrics();sheets.replaceChildren();
     projectPreview.render(model);
     await document.fonts.ready;
     projectPreview.render(model);
     const body=model.items.find(b=>b!==tail&&b.type==='p'&&b.field==='body')||
      model.items.find(b=>b!==tail&&b.type==='p');
     if(body)body.text+='合成段落复验';
     const grid=model.items.find(b=>b.type==='grid'&&b.rows.length>1);
     if(grid)grid.rows[1]=grid.rows[1].map((s,j)=>j===1?s+'复验':s);
     const sheet=model.items.find(b=>b.type==='sheetPage');
     if(sheet){
      const cell=sheet.rows.flatMap(r=>r.cells).filter(c=>c.merge!=='continue')
       .flatMap(c=>c.paras).find(para=>!para.pics);
      if(cell)cell.text+='合成表格复验';
     }
     tail.text='复核乙';
     const hot=projectPreview.render(model,'docBody'),markup=sheets.innerHTML;
     resetMetrics();sheets.replaceChildren();
     const cold=projectPreview.render(model);
     if(sheets.innerHTML!==markup||JSON.stringify(hot)!==JSON.stringify(cold)||!sheets.textContent.includes('复核乙')){
      throw Error('incremental preview differs from cold render: '+name);
     }
     kinds.push(name);
    }
   }finally{resetMetrics();projectUI.render()}
   return kinds.length;
  });
  assert(covered>0);
  console.log('incremental vs cold preview, project templates:',covered);
  await p.fill('#topicName','关于保养的公告');assert.equal((await draft()).title,'关于保养的公告');await p.fill('#docBody','甲 & 乙 <测试>');await p.fill('#docIssuer','示例中心');
  await p.selectOption('#docStandard','official');await check();
  await p.selectOption('#docStandard','custom');await p.fill('[data-doc=leading]','14');
  assert.equal(await p.evaluate(()=>projectUI.check()),null);
  await p.fill('[data-doc=leading]','25');await check();
  await p.click('#profiles summary');await p.fill('#projectAlias','示例');await p.fill('#projectOrg','测试服务中心');
  await p.click('#saveProfile');await p.click('#useProfile');assert.equal((await draft()).issuer,'测试服务中心');
  await select('对外通知');await p.fill('#topicName','车库清洗');assert.equal((await draft()).title,'关于车库清洗的通知');await p.fill('#docBody','现场信息');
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
   cb.setData('text/plain', Array.from({length:56},(_,i)=>i===0?'"事项\n编号 1"\t"部门""甲"""\t':'事项'+(i+1)+'\t部门甲\t待确认').join('\r\n'));
   el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:cb,bubbles:true,cancelable:true}));
  });
  await ready();await check();d=await draft();
  assert.equal(d.rows.length,56);assert.equal(d.date,'2024-02-29');
  assert.deepEqual(d.rows[0],['事项 编号 1','部门"甲"','']);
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
  assert.deepEqual(d.rows[0],['事项 编号 1','部门"甲"','']);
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
  await select('项目请示');
  assert.equal(await p.locator('#requestCategory option').count(),7);
  await p.selectOption('#requestCategory','固定资产采购');await p.fill('#requestProject','样本花园');
  assert.equal((await draft()).title,'关于样本花园采购固定资产的请示');
  await p.fill('#docTitle','关于样本花园服务方案的请示');await p.selectOption('#requestCategory','消杀服务合同');
  assert.equal((await draft()).title,'关于样本花园服务方案的请示');
  await p.fill('#docDate','2024-02-29');await p.fill('#requestSerial','7');await ready();
  assert.equal(await p.innerText('#requestNumber'),'湖南分公司样本花园[2024]007号');
  await p.fill('#requestYear','2023');await p.fill('#docBody','拟组织复核。');await p.fill('#requestTerms','单价和次数请核对。');
  assert.equal(await p.evaluate(()=>projectUI.check()),null);
  await p.fill('#requestDecision','申请核定方案。');await ready();await check();
  assert.match(await p.innerText('#requestChecks'),/年份/);
  assert.equal(await p.textContent('.paper .requestHead'),'湖南分公司样本花园[2023]007号');
  const sig=p.locator('.docP[data-field=issuer]');
  assert(await p.evaluate(()=>{
   const title=document.querySelector('.docP[data-field=title]');
   if(getComputedStyle(title).fontWeight!=='700')return false;
   document.documentElement.classList.add('nativePDF');
   try{
    const style=getComputedStyle(title);
    return style.fontWeight==='400'&&parseFloat(style.webkitTextStrokeWidth)>0;
   }finally{document.documentElement.classList.remove('nativePDF')}
  }),'native PDF title must use a single stroke instead of synthesized bold');
  assert.deepEqual((await sig.textContent()).split('\n'),['深圳市北方物业管理有限公司','湖南分公司','样本花园客户服务中心','2024年2月29日']);
  assert.equal(await sig.evaluate(el=>getComputedStyle(el).textAlign),'center');
  const bounds=()=>p.evaluate(async()=>{try{return await beginPDF(true)}finally{finishPDF(true)}});
  assert.deepEqual(await bounds(),[1,516,647]);
  await noEmbed();await p.fill('[data-doc=number]','测试编号');await ready();
  assert(await p.isDisabled('#requestYear'));assert(await p.isDisabled('#requestSerial'));
  assert.equal(await p.textContent('.paper .requestHead'),'测试编号');
  await p.fill('[data-doc=number]','');await ready();assert(!await p.isDisabled('#requestSerial'));
  const requestFile=await save('#export','公文-008-样本.docx'),other=path.join(dir,'公文-007-另存.docx');
  // WPS may insert a transparent, empty VML box in the sign-off. Only this
  // empty decoration may pass through. Never drop a populated or visible box.
  const boxes=await p.evaluate(async encoded=>{
   const open=blob=>wordSource.open(new File([blob],'示例.docx'));
   const {pkg}=await open(from64(encoded));
   const insert=async (inner,fill='f')=>{
    const box=`<w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" type="#_x0000_t202" filled="${fill}" stroked="f"><v:fill on="f"/><v:stroke on="f"/><v:textbox><w:txbxContent><w:p>${inner}</w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;
    const pos=pkg.source.lastIndexOf('</w:p>');
    return open(await pkg.write(pkg.source.slice(0,pos)+box+pkg.source.slice(pos),()=>{}));
   };
   const empty=await insert(''),full=await insert('<w:r><w:t>签名</w:t></w:r>'),visible=await insert('','t');
   empty.body.at(-1).parts.find(x=>x.kind==='text').value='样本公司';
   const edited=await open(await wordSource.save(empty));
   return [empty.publicKind,full.unsupported,visible.unsupported,
    edited.pkg.doc.getElementsByTagNameNS('*','txbxContent').length,edited.body.at(-1).text().startsWith('样本公司')];
  },(await fs.readFile(requestFile)).toString('base64'));
  assert.deepEqual(boxes,['项目请示',1,1,1,true]);
  await fs.copyFile(requestFile,other);
  await loadDoc([requestFile,other]);assert.match(await p.innerText('#diagnostics'),/文件名序号/);
  await p.click('#batchCheck');await p.waitForFunction(()=>!$('batchCheck').disabled);
  assert.match(await p.innerText('#batchResults'),/相同编号/);
  await toForm('项目请示');d=await draft();
  assert.equal(d.date,'2024-02-29');assert.equal(d.request.year,'2023');assert.equal(d.request.serial,'007');
  assert.equal(d.request.terms,'单价和次数请核对。');assert.equal(d.request.decision,'申请核定方案。');
  await p.selectOption('#requestPaper','a4');await ready();await check();assert.deepEqual(await bounds(),[1,595,842]);
  await p.click('#anotherRequest');d=await draft();
  assert.equal(d.request.project,'样本花园');assert.equal(d.request.paper,'a4');
  assert(!d.request.year&&!d.request.serial&&!d.request.terms&&!d.request.decision&&!d.body&&!d.number);
  assert.equal(d.date,await p.evaluate(()=>letterTools.today()));
  assert.equal(await p.evaluate(()=>projectUI.openDraft({...projectUI.get(),date:''},true)),true);
  assert.equal((await draft()).date,d.date);
  await select('户内整改日报');
  const daily=k=>'#dailyFields [data-daily="'+k+'"]';
  await p.click('#profiles summary');await p.selectOption('#profilesList','示例');
  const beforeProfile=messages.length;
  await p.click('#useProfile');
  assert.equal((await draft()).daily.project,'示例');assert.equal(messages.length,beforeProfile);
  await p.fill(daily('project'),'示例二期');await p.fill(daily('closed'),'0');
  assert.equal(messages.length,beforeProfile);
  const beforeCancel=await draft();
  accept=false;await p.click('#useProfile');accept=true;
  assert.match(messages.at(-1),/示例二期.*保留.*房号/);
  assert.deepEqual(await draft(),beforeCancel);
  await p.click('#useProfile');
  assert.deepEqual((await draft()).daily,{...beforeCancel.daily,project:'示例'});
  await p.fill(daily('closed'),'');await p.click('#profiles summary');
  const rate=async (total,closed,label,printed=label)=>{
   await p.fill(daily('total'),total);await p.fill(daily('closed'),closed);await ready();
   assert.equal(await p.innerText('#dailyRate'),label);
   assert((await text()).includes('销项率'+printed+'。'));
  };
  assert.equal(await p.locator('[data-daily="rate"]').count(),0);
  assert.equal(await p.locator('#dailyFields input[data-daily]').count(),42);
  assert.equal(await p.locator('#dailyFields .dailyResult').count(),11);
  assert.match(await text(),/｜____月____日户内整改进度汇报/);
  assert.deepEqual(await bounds(),[1,595,842]);
  await p.click('#dailyToday');
  assert.deepEqual(await p.evaluate(()=>[projectUI.get().daily.month,projectUI.get().daily.day]),(await p.evaluate(()=>letterTools.today())).split('-').slice(1).map(x=>String(+x)));
  await p.fill(daily('project'),'样本花园一期');
  await p.fill(daily('month'),'２');await p.fill(daily('day'),'29');
  for(const r of [['4','','待计算','____%'],['4','0','0%'],['4','4','100%'],['4','5','—'],['0','0','—'],['32','1','3.13%'],['３','２','66.67%']])await rate(...r);
  await rate('12331','123','1%');
  assert.equal(await p.innerText('#dailyOpen'),'12208');
  assert((await text()).includes('尚未销项12208条'));
  await rate('','','待计算','____%');
  assert.equal(await p.innerText('#dailyOpen'),'待计算');
  await rate('3','2','66.67%');
  await p.fill(daily('homes'),'2');await p.fill(daily('full'),'1');
  await p.fill(daily('passed'),'1');await p.fill(daily('failed'),'0');
  await p.fill(daily('urgentTotal'),'1');await p.fill(daily('urgentClosed'),'0');
  const firstFirm='#dailyFirms .dailyCard:first-child ';
  await p.fill(firstFirm+'[data-daily=name]','示例 & 单位 <甲>');
  await p.fill(firstFirm+'[data-daily=range]','示例单元');
  await p.fill(firstFirm+'[data-daily=dueHour]','0');
  await p.click('#dailyFirm0Add');
  for(let i=0;i<3;i++){
   await p.locator(firstFirm+'[data-daily=label]').nth(i).fill('问题 '+(i+1));
   await p.locator(firstFirm+'[data-daily=count]').nth(i).fill(String(i));
  }
  await p.click('#dailyFill');await ready();
  const summary=(await draft()).daily;
  assert.deepEqual([summary.open,summary.partial,summary.checked,summary.urgentOpen,summary.firms[0].total],['1','1','1','1','3']);
  for(const k of ['open','partial','urgentOpen'])assert.equal(await p.locator(daily(k)).count(),0);
  await p.fill(daily('full'),'2');await p.fill(daily('urgentClosed'),'1');
  await p.waitForFunction(()=>$('dailyPartial').textContent==='0'&&$('dailyUrgentOpen').textContent==='0');
  await p.fill(daily('full'),'1');await p.fill(daily('urgentClosed'),'0');
  await p.click('#dailyAddFirm');
  await p.fill('#dailyFirms .dailyCard:last-child [data-daily=name]','第二家单位');
  await p.fill(daily('planCheck'),'0');await ready();await check();
  const originalDaily=(await draft()).daily;
  assert.equal(originalDaily.firms.length,2);
  assert.equal(originalDaily.rate,'66.67%');
  // Stub the clipboard to avoid touching the user's pasteboard.
  const copied=await p.evaluate(async()=>{
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:t=>{window.dailyCopyQA=t}}});
   await $('dailyCopy').onclick();delete navigator.clipboard;
   return window.dailyCopyQA;
  });
  assert.match(copied,/销项率66.67%/);assert.match(copied,/今日新增问题____条/);
  assert.match(copied,/第二家单位/);
  const reportDoc=await save('#export','daily.docx'),reportDraft=await save('#save','daily.json');
  const emptyDaily=await save('#blankForm','daily-blank.docx');
  assert.deepEqual((await draft()).daily,originalDaily);
  await p.click('#dailyNext');await ready();
  const cleanDaily=(await draft()).daily;
  assert.equal(cleanDaily.project,originalDaily.project);
  assert.equal(cleanDaily.firms.length,1);
  assert.doesNotMatch(await text(),/第二家单位|66\.67%|问题 1/);
  await p.click('#parseDraft');await p.fill('#pasteText',copied);await p.click('#fillText');await ready();
  assert.deepEqual((await draft()).daily,originalDaily);
  await p.click('#parseDraft');await p.fill('#pasteText',copied+'\n不能丢失');await p.click('#fillText');
  assert.deepEqual((await draft()).daily,originalDaily);await p.click('#cancelPaste');
  await p.click('#dailyNone');await ready();
  assert.match(await text(),/今日无须地产协调/);assert.equal((await draft()).daily.firms.length,0);
  await p.setInputFiles('#load',reportDraft);await p.waitForFunction(()=>projectUI.get().daily?.firms.length===2);
  assert.deepEqual((await draft()).daily,originalDaily);
  await select('项目请示');await select('户内整改日报');assert.deepEqual((await draft()).daily,originalDaily);
  await p.reload();await ready();assert.deepEqual((await draft()).daily,originalDaily);
  await loadDoc(emptyDaily);await toForm('户内整改日报');assert.deepEqual((await draft()).daily,cleanDaily);
  await loadDoc(reportDoc);await toForm('户内整改日报');assert.deepEqual((await draft()).daily,originalDaily);
  await p.click('#dailyFirm0Delete2');await p.click('#dailyFirm1Remove');
  assert.equal((await draft()).daily.firms[0].issues.length,2);
  assert.equal((await draft()).daily.firms.length,1);
  // A failed paste leaves the existing rows and source text intact.
  await p.click('#dailyGoUnits');await p.click('#dailyUnitsPaste');
  await p.fill('#dailyUnitsText','1.A-201（2条）：外窗。\n2、B-402(1条)：修补。');
  await p.click('#dailyUnitsAppend');await ready();
  assert.equal(await p.innerText('#dailyUnitsStats'),'2 户 · 3 条');
  await p.click('#dailyUnitsPaste');await p.fill('#dailyUnitsText','1. C-503（1条）：待核。\n坏行');
  await p.click('#dailyUnitsAppend');assert.match(await p.innerText('#dailyUnitsStatus'),/第 2 行/);
  assert.equal((await draft()).daily.urgentUnits.length,2);
  await p.click('#dailyUnitsClose');await p.click('#dailyGoTrades');
  await p.click('#dailyTradesPreset0');await p.click('#dailyTradesCommon');await ready();
  assert.deepEqual((await draft()).daily.trades.map(r=>r.trade),['地坪漆','燃气','消防','弱电','强电']);
  const pro='#dailyTradesList .dailyCard:first-child ';
  await p.fill(pro+'[data-daily=area]','地下车库');
  await p.fill(pro+'[data-daily=count]','2');
  await p.fill(pro+'[data-daily=pending]','局部起皮。');
  await p.fill(pro+'[data-daily=progress]','复查待安排。');await ready();
  assert.match(await text(),/共2户、3条/);assert.match(await text(),/七、下一步安排/);
  const detailDaily=(await draft()).daily;
  const detailDoc=await save('#export','daily-detail.docx');
  await loadDoc(detailDoc);await toForm('户内整改日报');
  assert.deepEqual((await draft()).daily,detailDaily);
  await p.click('#dailyUnit0Remove');await ready();
  assert.equal(await p.innerText('#dailyUnitsStats'),'1 户 · 1 条');
  for(let i=0;i<5;i++)await p.click('#dailyTrade0Remove');
  await ready();assert.match(await text(),/六、下一步安排/);assert(!((await draft()).daily.trades));
  await p.click('#dailyUnit0Remove');await ready();
  assert(!((await draft()).daily.urgentUnits));
  const reportKind='承接查验及整改进度汇报';
  await select(reportKind);
  const handover=k=>p.locator('#dailyFields [data-handover="'+k+'"]');
  await handover('project').fill('示例园区');
  await handover('year').fill('2024');await handover('month').fill('12');await handover('day').fill('31');
  await handover('total').fill('２６');await handover('closed').fill('6');
  await p.waitForFunction(()=>document.querySelector('#dailyFields [data-result=open]')?.textContent==='20');
  assert.match(await text(),/问题销项率23\.1%/);
  assert.equal((await text()).split('尚未销项20条').length,3);
  const card=p.locator('.handoverTrades details').nth(2);
  await card.locator('summary').click();
  await card.locator('[data-handover=detail]').fill('示例点位待复查。');
  await handover('transfer').fill('待补交。');await ready();
  assert.match(await text(),/1\. 电梯系统（重点问题）/);
  assert.doesNotMatch(await text(),/消防系统/);
  await p.getByRole('button',{name:'沿用至次日',exact:true}).click();await ready();
  const carried=(await draft()).handover;
  assert.deepEqual([carried.year,carried.month,carried.day,carried.total,carried.closed],['2025','1','1','26','6']);
  assert(!carried.transfer&&!carried.systems[2].detail);
  const groupKind='工程整改进度汇报（集团版）';
  await select(groupKind);
  assert.equal(await p.locator('.handoverTrades details').count(),13);
  assert.equal(await p.locator('#dailyFields .dailyJump button').count(),8);
  await handover('project').fill('演示苑');await handover('department').fill('样例事业部');
  for(const [k,v] of Object.entries({year:'2024',month:'12',day:'31',total:'100',closed:'25',homes:'8',full:'4',
   urgentTotal:'18',urgentClosed:'6',urgentHomes:'3',urgentFull:'2'}))await handover(k).fill(v);
  await p.waitForFunction(()=>document.querySelector('#dailyFields [data-result=urgentHomeRate]')?.textContent==='66.7%');
  const phone=p.locator('.handoverTrades details').nth(3);
  await phone.locator('summary').click();
  await phone.getByRole('button',{name:'＋ 添加点位',exact:true}).click();
  await handover('location').last().fill('示例点位');
  await handover('result').last().fill('两处待核');
  await p.waitForFunction(()=>document.querySelector('#sheets')?.textContent.includes('两处待核'));
  assert.match(await text(),/加急问题18条6条12条33\.3%/);
  assert.equal(await p.locator('#sheets .groupPaperTable').count(),2);
  assert.equal(await p.locator('#sheets .groupPaperHead.pagenum').count(),6);
  assert.match(await text(),/样例事业部\s*\|\s*6/);
  await p.getByRole('button',{name:'沿用至次日',exact:true}).click();await ready();
  const newGroup=(await draft()).handover;
  assert.deepEqual([newGroup.year,newGroup.month,newGroup.day,newGroup.total,newGroup.department],['2025','1','1','100','样例事业部']);
  assert.deepEqual(newGroup.points[5],{location:'示例点位',result:''});
  assert.doesNotMatch(await text(),/两处待核/);
  assert(await p.evaluate(()=>projectUI.openDraft({...projectDocs.blank('通知'),title:'巡查安排',
   issuer:'示例办公室',dept:'',to:'各站',body:'请执行。',embed:false,branding:false},true)));
  await p.fill('#docNumber input','国办发〔2025〕第0041号');
  await p.waitForFunction(()=>$('sheets').textContent.includes('国办发〔2025〕41号'));
  const regular=await save('#export','regular-notice.docx');
  await loadDoc(regular);await toForm('通知');
  const normalNotice=await draft();
  assert.equal(normalNotice.title,'巡查安排');assert.equal(normalNotice.number,'国办发〔2025〕41号');
  assert.equal(normalNotice.body,'请执行。');
  await select('印发通知');
  assert(await p.isHidden('#centerPicker')&&await p.isHidden('#docNumber')&&await p.isVisible('#dispatchFields'));
  await p.fill('#docIssuer','示例办公室');await p.fill('[data-doc=dept]','示例管理处');
  await p.fill('#docTitle','巡查工作规定');await p.fill('#docTo','各站：');
  await p.fill('#docDate','2026-02-06');await p.fill('#docBody','请认真执行。');
  await p.fill('#dispatchPrefix','示办发');await p.fill('#dispatchSerial','0012');
  await p.waitForFunction(()=>$('sheets').textContent.includes('示办发〔2026〕12号'));
  await p.fill('#docDate','2027-02-06');
  await p.waitForFunction(()=>$('sheets').textContent.includes('示办发〔2027〕12号'));
  await p.evaluate(()=>{
   const data=new DataTransfer();data.setData('text/plain','示办发[2025]0041号');
   $('dispatchPrefix').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,cancelable:true,bubbles:true}));
  });
  await p.check('#dispatchNote');await ready();await check();
  const issue='示办发〔2025〕41号',signature='示例办公室　　示例管理处';
  const expected=[signature+'关于印发《巡查工作规定》的通知',issue,'各站：','请认真执行。',signature+'2027年2月6日','（此件公开发布）'];
  const paragraphs=()=>p.locator('#sheets .docP').evaluateAll(ps=>ps.map(q=>q.textContent.replace(/\n/g,'')));
  assert.deepEqual(await paragraphs(),expected);
  assert.equal(await p.locator('#sheets .docRule').count(),0);
  assert.equal(await p.locator('#sheets [data-field=number]').evaluate(n=>getComputedStyle(n).textAlign),'center');
  const beforeIssue=await draft();
  await p.evaluate(d=>projectUI.receiveEdit({...d,dispatch:{...d.dispatch,note:false,serial:'52'}}),beforeIssue);
  await p.waitForFunction(()=>$('sheets').textContent.includes('示办发〔2025〕52号')&&!$('sheets').textContent.includes('此件公开发布'));
  assert.equal(await p.isChecked('#dispatchNote'),false);
  assert.equal((await draft()).dispatch.note,false);
  await p.evaluate(d=>projectUI.receiveEdit(d),beforeIssue);
  await p.waitForFunction(()=>$('sheets').textContent.includes('此件公开发布'));
  assert.deepEqual((await draft()).dispatch,beforeIssue.dispatch);
  const copy=await save('#export','dispatch.docx'),savedNotice=await save('#save','dispatch.json');
  await p.selectOption('#dispatchLayout','red');await ready();await check();
  assert.equal(await p.locator('#sheets .docRule').count(),1);
  assert.deepEqual((await paragraphs()).slice(0,3),['示例办公室文件',issue,expected[0]]);
  await p.setInputFiles('#load',savedNotice);
  await p.waitForFunction(()=>$('dispatchLayout').value==='plain');
  assert.deepEqual((await draft()).dispatch,beforeIssue.dispatch);
  await loadDoc(copy);await toForm('印发通知');
  assert.deepEqual((await draft()).dispatch,beforeIssue.dispatch);
  assert.equal((await draft()).title,'巡查工作规定');
  assert.equal((await draft()).dept,'示例管理处');assert.deepEqual(await paragraphs(),expected);
  await p.fill('[data-doc=dept]','示例二处');await p.fill('#dispatchSerial','0007');
  await p.waitForFunction(()=>$('sheets').textContent.includes('示办发〔2025〕7号'));
  assert.deepEqual((await paragraphs()).slice(0,2),[expected[0].replace('示例管理处','示例二处'),'示办发〔2025〕7号']);
  await p.click('#parseDraft');
  await p.fill('#pasteText','示例办公室关于印发《核对办法》的通知\n示办函〔2026〕3号\n各部门：\n请核对。\n示例办公室\n2026年4月1日');
  await p.click('#fillText');await ready();await check();
  assert.deepEqual((await draft()).dispatch,{prefix:'示办函',year:'2026',serial:'3',note:false});
  assert.equal((await draft()).dept,'');assert(!(await text()).includes('示例管理处'));
  await loadDoc(warm);await toForm('温馨提示');assert.equal((await draft()).showDate,false);
  assert(await p.isHidden('#dispatchFields')&&await p.isVisible('#signFields #docIssuer'));
  await p.fill('#docBody','保留此草稿');await p.reload();await ready();
  assert.equal((await draft()).body,'保留此草稿');
  for(const width of [1000,860,768,420,390,360]){
   await p.setViewportSize({width,height:830});
   for(const name of ['会议纪要','温馨提示','整改通知书','工程维改工作报告','项目请示','户内整改日报',reportKind,groupKind]){
    await select(name);
    assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('#quickTypes button,#docEditor,.editor')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.id||n.className)),[],width+' '+name);
   }
  }
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  console.log('Offline template switching, profiles, DOCX round-trip, printable A4, signatures, daily automatic rates, coordination, batch and progress controls OK');
 }finally{await browser.close();await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
