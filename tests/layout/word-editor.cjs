'use strict';
require('../hosted-only.cjs');
// The exact packaged task pane and JS run offline, with synthetic Word host
// objects. A passing mock is not a live Word installation or rendering test.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const mount=require('./word-pane-host.cjs');
async function run(){
 const browser=await chromium.launch({headless:true,channel:process.argv[2]||'chrome'});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:316,height:740}});
  const errors=[];
  page.setDefaultTimeout(9000);
  const command=await mount(page,errors);
  assert.deepEqual(errors,[],'packaged Word scripts must all load');
  await require('./word-date.cjs').run(browser);
  await require('./provenance.cjs')(page);
  await require('./recognition.cjs')(page);
  await require('./word-sections.cjs')(page);
  const check=await page.evaluate(()=>{
   const {doc,para}=mock;
   const ok=xml=>letterWordPane.checkBlank('\r',doc(xml))==='';
   const tags=['<w:pPr><w:pPrChange/></w:pPr>','<w:pPr><w:sectPr/></w:pPr>','<w:r><w:rPr><w:rPrChange/></w:rPr></w:r>','<w:tbl/>','<w:drawing/>','<w:sdt/>','<w:bookmarkStart w:name="named"/>','<w:fldChar/>','<w:commentRangeStart/>','<w:del/>',
    '<w:hyperlink/>','<w:headerReference/>','<w:footerReference/>','<w:object/>','<w:br w:type="page"/>','<w:footnoteReference/>'];
   const body=letterWordTemplates.bodyLayout('工作联系函','普通正文\n一、核对范围\n后面的内容');
   const note=letterWordTemplates.bodyLayout('对外通知','一、时间\n请准时到场。');
   const ind=v=>Array.from(new DOMParser().parseFromString(v.xml,'application/xml').getElementsByTagNameNS(mock.ns,'ind'),n=>n.getAttributeNS(mock.ns,'firstLine'));
   const detect=t=>letterWordTemplates.originalFields(doc(para(t)+para('请查收。')),[t,'请查收。']).kind;
   return {blank:ok('<w:p/>'+para('  ')),blocked:tags.every(n=>!ok('<w:p>'+n+'</w:p>'))&&!ok(para('已有文字')),body:ind(body),note:ind(note),
    kinds:['关于召开五月工作会的通知','需整改告知书','关于施工的公告','关于施工的温馨提示','项目约谈纪要','员工工作日报','某项目户内整改进度汇报','非标准任意资料'].map(detect),
    actions:Object.keys(letterRibbon).length,handlers:mock.handlers.size};
  });
  assert.deepEqual(check,{blank:true,blocked:true,body:['560','0','560'],note:['0','560'],
   kinds:['会议通知','整改告知书','公告','温馨提示','约谈记录表','工作日报','户内整改日报','Word 原稿'],actions:59,handlers:59});
  await page.waitForFunction(()=>document.querySelector('#documentKind').textContent==='会议通知');
  assert.ok(await page.isHidden('#templatesPanel')&&await page.isHidden('#layoutPanel')&&await page.isHidden('#fontPanel'));
  assert.equal(await page.evaluate(()=>mock.writes),0);
  const locationField=page.getByLabel('会议地点',{exact:true});
  await locationField.fill('');await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>mock.writes),0);
  assert.ok(await locationField.isEditable());
  // A user can still type in the previous fields while Word is reading.
  // Even an invalid value must survive the outstanding identification.
  await page.click('#reloadFields');
  assert.match(await page.innerText('#reloadFields'),/确认重新识别/);
  await page.evaluate(()=>{mock.pauseNext=true;document.querySelector('#reloadFields').click()});
  await page.waitForFunction(()=>!!mock.releaseRead);
  await locationField.fill('新会议室\n待确认');
  await page.evaluate(()=>mock.releaseRead());
  await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('识别期间有新输入'));
  assert.equal(await locationField.inputValue(),'新会议室\n待确认');
  assert.equal(await page.evaluate(()=>mock.targets[2].text),'会议地点：会议室');
  await page.click('#reloadFields');
  assert.match(await page.innerText('#reloadFields'),/确认重新识别/);
  await locationField.fill('东区会议室');
  await page.waitForFunction(()=>mock.targets[2].text==='会议地点：东区会议室');
  assert.equal(await page.evaluate(()=>mock.writes),1);
  await command('letter_selection');
  assert.equal(await page.evaluate(()=>mock.selectionWrites),0);
  await page.click('#connect');await page.waitForSelector('#selected:visible');
  await page.fill('#selected','第一行\n第二行');
  await page.click('#disconnect');
  assert.match(await page.innerText('#disconnect'),/确认放弃/);
  assert.equal(await page.inputValue('#selected'),'第一行\n第二行');
  await page.click('#disconnect');await page.waitForSelector('#selected',{state:'hidden'});
  assert.equal(await page.evaluate(()=>mock.selection.text),'当前段');
  // A pure selection remains editable. If a second style is applied in
  // Word while connected, replacing that same text must be refused.
  await page.evaluate(()=>{
   mock.selection.insertText=function(value,mode){
    if(mode!=='Replace')throw Error('unexpected insertion');
    mock.selectionWrites++;this.text=value;return this;
   };
   mock.plainSelection=mock.selection.getOoxml;
  });
  await page.click('#connect');await page.waitForSelector('#selected:visible');
  await page.fill('#selected','保留格式');await page.waitForFunction(()=>mock.selection.text==='保留格式');
  await page.evaluate(()=>{
   mock.selection.getOoxml=()=>({value:mock.doc('<w:p><w:r><w:t>保留</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>格式</w:t></w:r></w:p>')});
  });
  await page.fill('#selected','误覆盖');await page.waitForSelector('#selectionEditor .conflict');
  assert.deepEqual(await page.evaluate(()=>[mock.selection.text,mock.selectionWrites,mock.writes]),['保留格式',1,1]);
  await page.click('#disconnect');await page.click('#disconnect');
  await page.waitForSelector('#selected',{state:'hidden'});
  await page.evaluate(()=>{mock.selection.getOoxml=mock.plainSelection;mock.selection.text='当前段'});
  await page.evaluate(()=>mock.fields());await command('letter_edit');
  await page.waitForFunction(()=>document.querySelector('#documentKind').textContent==='工作联系函');
  assert.equal(await page.locator('#fields textarea').count(),4);
  const target=page.locator('#fields textarea').nth(1);
  await target.focus();
  await target.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionstart')));
  await target.fill('输入中');await page.waitForTimeout(290);
  assert.equal(await page.evaluate(()=>mock.writes),1);
  const status=await page.evaluate(()=>{
   document.querySelector('#read').click();return document.querySelector('#status').textContent;
  });
  assert.match(status,/待同步结束后再采集分页/);
  await target.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend')));
  await target.fill('办公室');await page.waitForFunction(()=>mock.controls[1].text==='办公室'&&mock.controls[2].text==='办公室');
  await page.locator('#fields textarea').nth(2).fill('  第一段\n\n一、核查\n第二段');
  await page.waitForFunction(()=>mock.controls[3].text==='第一段\r一、核查\r第二段');
  assert.doesNotMatch(await page.evaluate(()=>mock.placed),/<w:br/);
  await page.evaluate(()=>{mock.controls[2].text='Word 中已修改'});
  await target.fill('已过期');await page.waitForSelector('#fields .conflict');
  assert.deepEqual(await page.evaluate(()=>mock.controls.slice(1,3).map(c=>c.text)),['办公室','Word 中已修改']);
  // Reverting to the original pane value must still recheck Word.
  await page.evaluate(()=>{
   mock.controls[4].text='Word 已修改结语';
   const ending=document.querySelector('#fields textarea[placeholder="结语"]');
   for(const v of ['临时输入','']){ending.value=v;ending.dispatchEvent(new Event('input',{bubbles:true}))}
  });
  await page.waitForFunction(()=>document.querySelectorAll('#fields .conflict').length===2);
  assert.equal(await page.evaluate(()=>mock.controls[4].text),'Word 已修改结语');
  await command('letterBold');await command('letterRed');await command('letter_indent2');await command('letter_spacing4');
  assert.deepEqual(await page.evaluate(()=>[mock.selection.font.bold,mock.selection.font.color,mock.selection.paragraphs.items[0].firstLineIndent,
   mock.selection.paragraphs.items[0].lineSpacing]),[true,'#C00000',28,28]);
  await page.evaluate(()=>{
   Object.assign(mock.selection.paragraphs.items[0],{spaceBefore:6,spaceAfter:4});
   const styled=mock.para(mock.selection.text).replace('<w:spacing ', '<w:keepNext/><w:keepLines/><w:widowControl w:val="0"/><w:spacing w:before="120" w:after="80" ');
   mock.selection.getOoxml=()=>({value:mock.doc(styled+'<w:p><w:pPr/></w:p>')});
  });
  // Enter through the installed ribbon. No writer, including an identical
  // text replacement, should run while inspecting or exporting the selection.
  const state=()=>page.evaluate(()=>JSON.stringify({
   text:mock.selection.text,font:mock.selection.font,para:mock.selection.paragraphs.items[0],
   writes:mock.writes,selection:mock.selectionWrites,targets:mock.targets.map(p=>p.text),fields:mock.controls.map(c=>c.text)
  }));
  const beforeInspect=await state();
  await command('letter_inspect');await page.waitForSelector('#inspectSave:visible');
  assert.match(await page.innerText('#inspectPara'),/固定 26 磅/);
  assert.match(await page.innerText('#inspectPages'),/第 2–3 页/);
  assert.match(await page.textContent('#inspectPara'),/与下段同页开启段中不分页开启孤行控制关闭/);
  const style=await page.evaluate(async()=>JSON.parse(await (await fetch(document.querySelector('#inspectSave').href)).text()));
  assert.deepEqual(style,{format:'letter-body-style/1',style:{font:'仿宋_GB2312',size:14,indent:560,chars:'',line:520,rule:'exact',
   align:'both',before:120,after:80,keepNext:true,keepLines:true,widow:false}});
  assert.equal(await state(),beforeInspect);
  await page.evaluate(()=>{
   mock.selection.getOoxml=()=>({value:mock.doc(mock.para('段距').replace('<w:spacing ','<w:spacing w:afterLines="100" '))});
   mock.move();
  });
  await page.waitForFunction(()=>document.querySelector('#styleStatus').textContent.includes('不能导出为固定磅值'));
  assert.ok(await page.isHidden('#inspectSave'));
  assert.equal(await page.getAttribute('#inspectSave','href'),null);
  assert.equal(await state(),beforeInspect);
  // A mixed pagination switch must block style export even at identical font/size.
  await page.evaluate(()=>{
   mock.selection.getOoxml=()=>({value:mock.doc(mock.para('甲')+mock.para('乙').replace('<w:spacing','<w:keepNext/><w:spacing'))});
   mock.selection.paragraphs.items.push({...mock.selection.paragraphs.items[0]});mock.move();
  });
  await page.waitForFunction(()=>document.querySelector('#inspectXML').textContent.includes('乙'));
  assert.ok(await page.isHidden('#inspectSave'));
  await page.evaluate(()=>{
   mock.selection.getOoxml=()=>({value:mock.doc(mock.para('第一段')+mock.para('第二段').replace(/520/,'600'))});
   mock.selection.paragraphs.items[1].lineSpacing=30;mock.move();
  });
  await page.waitForFunction(()=>document.querySelector('#inspectPara').textContent.includes('混合'));
  assert.ok(await page.isHidden('#inspectSave'));
  await page.evaluate(()=>{mock.selection.font.size=null;mock.selection.pages.items=[{index:5,width:595,height:842}];mock.move();mock.move()});
  await page.waitForFunction(()=>document.querySelector('#inspectPages').textContent.includes('第 5 页'));
  assert.ok(await page.isHidden('#inspectSave'));
  await command('letter_layout');
  assert.deepEqual(await page.evaluate(()=>[mock.starts,mock.stops,document.getElementById('inspectXML').textContent]),[1,1,'']);
  await command('letter_edit');
  await page.click('#reloadFields');
  assert.equal(await target.inputValue(),'已过期');
  assert.match(await page.innerText('#reloadFields'),/确认重新识别/);
  await page.evaluate(()=>{mock.set(['']);document.querySelector('#reloadFields').click()});
  await command('letter_edit');
  await page.waitForSelector('#templatesPanel:visible');
  await page.waitForFunction(()=>!document.getElementById('insert').disabled);
  await page.click('#byAudience');
  const issue=(key,v)=>page.fill('[data-issue="'+key+'"]',v);
  await issue('project','示例庭院');await issue('topic','道路改造');await issue('recipient','模拟地产单位');
  await issue('facts','现场仅核对一个点位');await issue('request','请复核交付标准');await issue('company','模拟发文单位');
  await page.click('[data-audience=team]');await issue('tasks','内部人员甲查验');
  await issue('team','内部部门');await issue('group','内部署名');await issue('returnBy','下午五点汇总');
  const preview=()=>page.innerText('.issuePreview');
  assert.match(await preview(),/现场仅核对一个点位.*[\s\S]*内部人员甲查验/);
  await page.click('[data-audience=owners]');
  await issue('scope','明天南门受影响');await issue('action','请按标识通行');
  await issue('contact','服务前台');await issue('center','客服中心');
  assert.match(await preview(),/示例庭院道路改造的通知/);
  assert.doesNotMatch(await preview(),/模拟地产|内部|仅核对|交付标准/);
  assert.ok(await page.isDisabled('#insert'));
  await page.click('.issueSubmit button');
  await page.waitForFunction(()=>!document.getElementById('insert').disabled);
  assert.match(await page.innerText('#summary'),/对外通知/);
  assert.equal(await page.evaluate(()=>!!mock.inserted),false);
  await page.click('[data-audience=developer]');
  assert.ok(await page.isDisabled('#insert'));
  assert.ok(await page.isHidden('#saveCopy'));
  assert.match(await preview(),/书面反馈|交付标准/);
  assert.doesNotMatch(await preview(),/内部人员甲|服务前台|下午五点/);
  await page.click('.issueClear');await page.click('.issueClear');
  assert.equal(await page.inputValue('[data-issue=project]'),'');
  await page.click('#browse');await page.waitForFunction(()=>!document.getElementById('insert').disabled);
  await page.click('#insert');await page.waitForFunction(()=>mock.inserted&&document.getElementById('documentKind').textContent==='工作联系函');
  assert.deepEqual(errors,[]);
  await require('./audit.cjs')(page,browser,command);
  console.log('Word task pane: context, blank protection, IME, linked updates, conflict, ribbon, selection and style export passed');
  page.on('console',e=>{if(e.text().startsWith('Synthetic fields'))console.log(e.text())});
  const report=await page.evaluate(async()=>{
   const bad=[],withoutControls=[];let count=0;
   for(const item of letterWordTemplates.catalog){
    try{
     const result=await letterWordTemplates.prepare(item.name);
     if(!result.canInsert||!result.file.size||result.font)throw Error('invalid template size or font');
     if(!result.count)withoutControls.push(item.name);
     if(item.name==='户内整改日报')mock.daily=result.names;
     if(['考核单','警告通知书'].includes(item.name)&&(result.names.length*2!==result.count||
       result.names.some(name=>/审批|签名|签字|签章/.test(name))))throw Error('paper copies were not safely linked');
     if(item.name==='工作报事单'&&!['报事事项','现场联系人','重点检查'].every(t=>result.names.includes(t)))throw Error('job form');
     if(item.name==='电梯保养通知'&&!['开始时间','结束时间','保养日期'].every(t=>result.names.includes(t)))throw Error('maintenance times');
     if(!result.names.every(name=>name.trim())||result.names.length>100)throw Error('invalid field names');
     if(['工作报事单','户内整改日报','项目请示','人员分工','考核单','电梯保养通知','项目合同'].includes(item.name))
      console.log('Synthetic fields',item.name,result.names.join('|'));
     count++;
    }catch(e){bad.push([item.name,e.message])}
   }
   return {count,bad,withoutControls};
  });
  console.log('Built-in templates',report.count,'without explicit fields',report.withoutControls);
  assert.deepEqual(report.bad,[]);assert.ok(report.count>=140);assert.deepEqual(report.withoutControls,[]);
  const field=name=>page.locator('#fields textarea[placeholder="'+name+'"]');
  const assertReport=async data=>page.waitForFunction(d=>Object.entries(d).every(([k,v])=>mock.reportValue(k)===v),data,{timeout:4800});
  const set=async values=>{for(const [k,v] of Object.entries(values))await field(k).fill(v)};
  const review=page.locator('#fields .dailyReview');
  const loadReport=async mode=>{
   await page.evaluate(mode=>{
    mock.controls=mock[mode].map((title,i)=>({id:i,tag:'la1-1234abcd-'+i+'~户内整改日报',title,text:'____',cannotEdit:false,
     insertText(s){mock.writes++;this.text=s}}));
    mock.reportValue=t=>mock.controls.find(c=>c.title===t).text;
   },mode);
   await command('letter_edit');
   await page.waitForFunction(mode=>document.querySelector('#documentKind').textContent==='户内整改日报'&&
    document.querySelectorAll('#fields textarea').length===mock[mode].length,mode);
  };
  await page.evaluate(()=>{mock.inserted=false});
  await command('letter_templates7');
  await page.waitForSelector('#dailyRows:visible');
  await page.waitForFunction(()=>!document.querySelector('#insert').disabled);
  assert.equal(await page.evaluate(()=>mock.inserted),false);
  await page.fill('#dailyWorkRows','100');
  await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('500'));
  assert.ok(await page.isDisabled('#insert')&&await page.isHidden('#saveCopy'));
  await page.fill('#dailyWorkRows','6');await page.fill('#dailyUrgentRows','3');await page.fill('#dailyTradeRows','2');
  await page.waitForFunction(()=>!document.querySelector('#insert').disabled&&document.querySelector('#summary').textContent.includes('110 个填写项'));
  await page.evaluate(async()=>{
   const custom=await letterWordTemplates.prepare('户内整改日报',false,{work:6,urgent:3,trades:2});
   if(!custom.canInsert||custom.names.length!==110||custom.count!==110||custom.font)throw Error('dynamic daily document');
   mock.expanded=custom.names;
  });
  await loadReport('expanded');
  assert.equal(await page.locator('#fields .jump option').count(),12);
  assert.equal(await review.isVisible(),false);
  await set({'明细6施工单位':'乙','明细6工种':'门窗','明细6累计':'12','明细6销项':'9','加急户1房号':'1栋101室','加急户1条数':'２',
   '加急户1主要未整改问题':'渗水','加急户3房号':'1-101','加急户3条数':'1','专业2条数':'3'});
  await assertReport({'明细6未销项':'3','明细6销项率':'75%','加急明细户数（3行）':'1','加急明细条数（3行）':'____','专业2条数':'3'});
  assert.match(await review.textContent(),/加急明细第 3 行与第 1 行是同一户/);
  assert.match(await review.textContent(),/专业明细第 2 行/);
  await set({'专业2名称':'门窗','专业2主要未整改问题':'收口','加急户3主要未整改问题':'密封','加急户3房号':'2-101'});
  await assertReport({'加急明细户数（3行）':'2','加急明细条数（3行）':'3','累计加急户数':'____','累计加急问题':'____'});
  await field('加急户1条数').fill('');
  await assertReport({'加急明细条数（3行）':'____','加急明细户数（3行）':'2'});
  await page.evaluate(()=>{mock.controls.find(c=>c.title==='加急户3条数').text='4'});
  await field('加急户1条数').fill('5');await page.waitForSelector('#fields .conflict');
  await assertReport({'加急户1条数':'____','加急户3条数':'4','加急明细条数（3行）':'____'});
  await page.click('#reloadFields');await page.click('#reloadFields');
  await page.waitForSelector('#fields .conflict',{state:'detached'});
  await page.evaluate(()=>{mock.controls.find(c=>c.title==='明细6施工单位').text='另一单位'});
  await field('明细6销项').fill('10');await page.waitForSelector('#fields .conflict');
  await assertReport({'明细6施工单位':'另一单位','明细6销项':'9','明细6未销项':'3','明细6销项率':'75%'});
  await page.click('#reloadFields');await page.click('#reloadFields');
  await page.waitForSelector('#fields .conflict',{state:'detached'});
  await loadReport('daily');
  assert.equal(await page.locator('#fields .jump option').count(),10);
  assert.equal(await review.isVisible(),false);
  await set({'汇报月份':'2','汇报日期':'31','累计涉及户数':'15','整户销项':'11','累计正式销项':'5'});
  await assertReport({'汇报日期':'31','未整户销项':'4','累计正式销项':'5'});
  await review.waitFor();
  assert.match(await review.textContent(),/汇报日期的月、日超出范围/);
  assert.match(await review.textContent(),/整户销项户数超过累计正式销项条数/);
  await set({'汇报日期':'29','累计问题':'１２３３１','累计正式销项':'123','累计涉及户数':'11','整户销项':'3'});
  await assertReport({'累计问题':'12331','尚未销项':'12208','整体销项率':'1%','未整户销项':'8'});
  await set({'累计加急户数':'3','加急已整户销项':'1','累计加急问题':'8','加急累计正式销项':'4'});
  await assertReport({'加急销户率':'33.33%','加急销项率':'50%','加急尚未销项':'4','加急未整户销项':'2','尚未销项':'12208'});
  await set({'已售累计问题':'0','已售正式销项':'0','未售累计问题':'8','未售正式销项':'0','明细1累计':'9','明细1销项':'2'});
  await assertReport({'已售销项率':'—','未售销项率':'0%','明细1未销项':'7','明细1销项率':'22.22%','明细2销项率':'____'});
  assert.ok(await page.locator('#fields textarea[readonly]').count()>=11);
  assert.match(await review.textContent(),/已售与未售的累计问题合计为 8，与总体 12331 不符/);
  assert.doesNotMatch(await review.textContent(),/月、日超出范围|单位工种第 2 行|户数超过累计正式销项条数/);
  await set({'累计加急户数':'14','现场复查':'3','通过并销项':'2','退回返修':'2'});
  await assertReport({'加急未整户销项':'13','退回返修':'2','累计问题':'12331'});
  assert.match(await review.textContent(),/加急户数超过累计户数/);
  assert.match(await review.textContent(),/今日通过与退回之和与现场复查不符/);
  const writes=await page.evaluate(()=>{
   mock.controls.find(c=>c.title==='整体销项率').text='0%';
   document.querySelector('#reloadFields').click();return mock.writes;
  });
  const recalc=page.getByRole('button',{name:/按 Word 原数重算/});
  await recalc.waitFor();
  assert.equal(await page.evaluate(()=>mock.writes),writes);
  await recalc.click();await assertReport({'整体销项率':'1%'});
  assert.equal(await page.evaluate(()=>mock.writes),writes+1);
  await field('累计正式销项').fill('-1');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>mock.reportValue('累计正式销项')),'123');
  await field('累计正式销项').fill('');
  await assertReport({'尚未销项':'____','整体销项率':'____'});
  await page.evaluate(()=>{mock.controls.find(c=>c.title==='累计问题').text='100'});
  await field('累计正式销项').fill('5');await page.waitForSelector('#fields .conflict');
  await assertReport({'累计问题':'100','累计正式销项':'____','尚未销项':'____'});
  const reload=async setup=>{
   await page.evaluate(setup);
   await page.evaluate(()=>{
    const btn=document.querySelector('#reloadFields');
    btn.click();
    if(btn.textContent.includes('确认重新识别'))btn.click();
   });
   await page.waitForFunction(()=>!letterWordPane.syncState().pending&&!document.querySelector('#fields .conflict'));
  };
  // The same room can be printed twice. Both controls participate, and
  // each completed pane write must update the next edit's reference.
  await reload(()=>{
   mock.controls=['房号','房号','现场情况'].map((title,i)=>({
    id:i,tag:'la1-78650234-'+(i===2?1:0)+'~整改通知书',title,cannotEdit:false,text:'〔'+title+'〕',
    insertText(value){this.text=value;mock.writes++}
   }));
  });
  await field('现场情况').fill('待核');
  await page.waitForFunction(()=>mock.controls[2].text==='待核');
  await set({'房号':'101','现场情况':'第一次核对'});
  await page.waitForFunction(()=>mock.controls.every((c,i)=>c.text===(i<2?'101':'第一次核对')));
  await set({'房号':'','现场情况':'重新核对'});
  await page.waitForFunction(()=>mock.controls.every((c,i)=>c.text===(i<2?'〔房号〕':'重新核对')));
  await field('房号').fill('202');
  await page.waitForFunction(()=>mock.controls[1].text==='202'&&!letterWordPane.syncState().pending);
  await page.evaluate(()=>{for(const c of mock.controls.slice(0,2))c.text='101'}); // Word undo / external edit.
  await field('现场情况').fill('202 的情况');await page.waitForSelector('#fields .conflict');
  assert.deepEqual(await page.evaluate(()=>mock.controls.map(c=>c.text)),['101','101','重新核对']);
  const original=()=>mock.set(['工作联系函','主题：现场复核','致：示例单位','请检查现场问题。']);
  await reload(original);
  const last=page.locator('#fields textarea').last();
  await page.evaluate(()=>{mock.targets[2].text='致：另一单位'});
  await last.fill('错误主送');await page.waitForSelector('#fields .conflict');
  assert.equal(await page.evaluate(()=>mock.targets[3].text),'请检查现场问题。');
  await reload(original);
  // A host-supplied paragraph mark has no XML break. A later manual
  // break is real content even if Word returns the same normalised text.
  await page.evaluate(()=>{
   const p=mock.targets[3];p.text+='\r';
   p.getOoxml=()=>({value:mock.doc(mock.para(p.text.replace(/\r$/,'')))});
  });
  await last.fill('正常修改。');await page.waitForFunction(()=>mock.targets[3].text==='正常修改。'&&!letterWordPane.syncState().pending);
  await page.evaluate(()=>{
   const p=mock.targets[3];
   p.getOoxml=()=>({value:mock.doc(mock.para(p.text).replace('</w:r>','<w:br/></w:r>'))});
  });
  await last.fill('错误覆盖');await page.waitForSelector('#fields .conflict');
  assert.equal(await page.evaluate(()=>mock.targets[3].text),'正常修改。');
  assert.deepEqual(errors,[]);
  console.log('Word daily form: balances, ratios, urgent, sales, trades, zero, missing values and concurrent changes passed');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
