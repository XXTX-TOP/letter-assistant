'use strict';
require('../hosted-only.cjs');
// The exact packaged task pane and JS run offline, with synthetic Word host
// objects. A passing mock is not a live Word installation or rendering test.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.resolve(__dirname,'../../dist/word-site/word',name),'utf8');
function fakeOffice(){
 const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const para=s=>'<w:p><w:pPr><w:spacing w:line="520" w:lineRule="exact"/><w:ind w:firstLine="560"/></w:pPr><w:r><w:rPr><w:rFonts w:eastAsia="仿宋_GB2312"/><w:sz w:val="28"/></w:rPr><w:t>'+s+'</w:t></w:r></w:p>';
 const doc=s=>'<w:document xmlns:w="'+ns+'"><w:body>'+s+'<w:sectPr/></w:body></w:document>';
 const sample=window.mock={ns,doc,para,handlers:new Map(),controls:[],targets:[],starts:0,stops:0,writes:0,visible:0};
 const listeners=new Map();
 const actions=sample.handlers;
 const apis={WordApi:1.5,WordApiDesktop:1.2};
 window.Office={
  HostType:{Word:'Word'},PlatformType:{Mac:'Mac'},EventType:{DocumentSelectionChanged:'sel'},
  AsyncResultStatus:{Succeeded:'succeeded'},
  context:{platform:'Mac',requirements:{isSetSupported:(k,v)=>(apis[k]||0)>=+v},
   document:{url:'file:///synthetic.docx',
    addHandlerAsync(k,fn,cb){sample.starts++;listeners.set(k,fn);cb({status:'succeeded'})},
    removeHandlerAsync(k,{handler},cb){if(listeners.get(k)===handler)listeners.delete(k);sample.stops++;cb({status:'succeeded'})}}},
  actions:{associate:(name,run)=>actions.set(name,run)},addin:{showAsTaskpane:async()=>{sample.visible++}},
  onReady(fn){if(fn)fn({host:'Word',platform:'Mac'});return Promise.resolve()}
 };
 const selection=sample.selection={
  load(){},getRange(){return selection},track(){},untrack(){},text:'当前段',font:{load(){},bold:false,italic:false,underline:'None',name:'仿宋_GB2312',size:14,color:'#000000'},
  getOoxml:()=>({value:doc(para(selection.text))}),
  pages:{load(){},items:[{index:2,height:842,width:595},{index:3,height:842,width:595}]},
  paragraphs:{load(){},items:[{style:'正文',font:{size:14},alignment:'Justified',firstLineIndent:28,lineSpacing:26,spaceBefore:0,spaceAfter:0,leftIndent:0,rightIndent:0}]}
 };
 sample.move=()=>listeners.get('sel')?.();
 sample.set=(lines)=>{
  sample.controls=[];
  sample.targets=lines.map(text=>{
   const node={text,tracked:false,track(){this.tracked=true},untrack(){this.tracked=false},load(){},getRange(){return node},
    search(v){const start=node.text.indexOf(v);return {load(){},items:start<0?[]:[{text:v,insertText(s){node.text=node.text.replace(v,s);sample.writes++}}]}},
    getOoxml:()=>({value:doc(para(node.text))}),insertText(s){sample.writes++;node.text=s}};
   return node;
  });
 };
 sample.set(['关于召开项目例会的通知','各位同事：','会议地点：会议室','请准时到场。']);
 const body={paragraphs:{get items(){return sample.targets},getFirstOrNullObject(){return sample.targets[0]},load(){},track(){},untrack(){}},
  getOoxml(){return {value:doc(sample.targets.map(p=>para(p.text)).join(''))}},load(){},get text(){return sample.targets.map(p=>p.text).join('\r')}};
 sample.fields=()=>{
  const tag='la1-11223344-';
  sample.controls=['主题','收文单位','收文单位','正文','结语'].map((title,i)=>({
   id:i,tag:tag+[0,1,1,2,3][i]+'~工作联系函',cannotEdit:false,title,text:'〔'+title+'〕',
   insertText(s){sample.writes++;this.text=s},
   insertOoxml(s){sample.writes++;sample.placed=s;const xml=new DOMParser().parseFromString(s,'application/xml');
    this.text=Array.from(xml.getElementsByTagNameNS(ns,'p'),p=>p.textContent).join('\r')}
  }));
 };
 const ctx={document:{body,getSelection(){return selection},contentControls:{load(){},get items(){return sample.controls},
  getByTag(tag){return {load(){},items:sample.controls.filter(c=>c.tag===tag)}}},
  insertFileFromBase64(){sample.inserted=true;sample.fields()}},sync:async()=>{
   if(sample.pauseNext){
    sample.pauseNext=false;
    await new Promise(resolve=>{sample.releaseRead=()=>{delete sample.releaseRead;resolve()}});
   }
  }};
 window.Word={run:async(...args)=>args.at(-1)(ctx)};
}
async function run(){
 const browser=await chromium.launch({headless:true,channel:process.argv[2]||'chrome'});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:316,height:740}});
  const errors=[];
  page.setDefaultTimeout(9000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected request')});
  const markup=read('taskpane.html').replace(/<script\b[^>]*><\/script>/g,'').replace(/<link\b[^>]*>/g,'');
  await page.setContent(markup);await page.addStyleTag({content:read('taskpane.css')});
  await page.evaluate(fakeOffice);
  for(const file of ['rules','collector','engine','inspect','editing','commands','taskpane'])await page.addScriptTag({content:read(file+'.js')});
  assert.deepEqual(errors,[],'packaged Word scripts must all load');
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
   const dispatch=letterWordTemplates.bodyLayout('印发通知','现印发给你们。\n请结合实际执行。');
   const ind=v=>Array.from(new DOMParser().parseFromString(v.xml,'application/xml').getElementsByTagNameNS(mock.ns,'ind'),n=>n.getAttributeNS(mock.ns,'firstLine'));
   const detect=t=>letterWordTemplates.originalFields(doc(para(t)+para('请查收。')),[t,'请查收。']).kind;
   return {blank:ok('<w:p/>'+para('  ')),blocked:tags.every(n=>!ok('<w:p>'+n+'</w:p>'))&&!ok(para('已有文字')),body:ind(body),note:ind(note),dispatch:ind(dispatch),
    kinds:['关于召开五月工作会的通知','需整改告知书','关于施工的公告','关于施工的温馨提示','项目约谈纪要','员工工作日报','某项目户内整改进度汇报','非标准任意资料'].map(detect),
    actions:Object.keys(letterRibbon).length,handlers:mock.handlers.size};
  });
  assert.deepEqual(check,{blank:true,blocked:true,body:['560','0','560'],note:['0','560'],dispatch:['640','640'],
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
  const command=name=>page.evaluate(async name=>{
   let n=0;await mock.handlers.get(name)({completed(){n++}});if(n!==1)throw Error('incomplete command '+name);
  },name);
  await page.evaluate(()=>letterWordPane.open('selection'));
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
   mock.selection.insertText=function(value){this.text=value;return this};
   mock.plainSelection=mock.selection.getOoxml;
  });
  await page.click('#connect');await page.waitForSelector('#selected:visible');
  await page.fill('#selected','保留格式');await page.waitForFunction(()=>mock.selection.text==='保留格式');
  await page.evaluate(()=>{
   mock.selection.getOoxml=()=>({value:mock.doc('<w:p><w:r><w:t>保留</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>格式</w:t></w:r></w:p>')});
  });
  await page.fill('#selected','误覆盖');await page.waitForSelector('#selectionEditor .conflict');
  assert.equal(await page.evaluate(()=>mock.selection.text),'保留格式');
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
  await page.evaluate(()=>{mock.selection.getOoxml=()=>({value:mock.doc(mock.para(mock.selection.text)+'<w:p><w:pPr/></w:p>')})});
  await command('letter_inspect');await page.waitForSelector('#inspectSave:visible');
  assert.match(await page.innerText('#inspectPara'),/固定 26 磅/);
  assert.match(await page.innerText('#inspectPages'),/第 2–3 页/);
  const style=await page.evaluate(async()=>JSON.parse(await (await fetch(document.querySelector('#inspectSave').href)).text()));
  assert.deepEqual(style,{format:'letter-body-style/1',style:{font:'仿宋_GB2312',size:14,indent:560,chars:'',line:520,rule:'exact'}});
  await page.evaluate(()=>{
   mock.selection.getOoxml=()=>({value:mock.doc(mock.para('第一段')+mock.para('第二段').replace(/520/,'600'))});
   mock.selection.paragraphs.items.push({...mock.selection.paragraphs.items[0],lineSpacing:30});mock.move();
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
     if(item.name==='通知'&&!['机关代字','年份','发文序号'].every(key=>result.names.includes(key)))throw Error('notice issue controls');
     if(item.name==='印发通知'){
      mock.dispatch=result.names;
      const required=['完整标题','主送机关','机关代字','年份','发文序号','正文','发文机关','成文日期'];
      if(result.count!==8||result.names.length!==8||required.some(key=>!result.names.includes(key)))throw Error('dispatch controls '+result.names.join(','));
     }
     if(item.name==='印发通知（联合发文）'){
      const required=['发文机关','联合发文机关','印发文件名','主送机关','机关代字','年份','发文序号','正文','成文日期'];
      if(result.count!==11||result.names.length!==9||required.some(key=>!result.names.includes(key)))throw Error('joint dispatch controls');
      mock.jointDoc=result.file;
      if(!letterWordTemplates.bodyLayout(item.name,'请执行。'))throw Error('missing joint dispatch body layout');
      mock.jointNames=result.names;
     }
     if(item.name==='户内整改日报')mock.daily=result.names;
     if(item.name==='承接查验及整改进度汇报'){
      if(result.count!==90||result.names.length!==87)throw Error('handover controls');
      mock.handover=result.names;
     }
     if(['考核单','警告通知书'].includes(item.name)&&(result.names.length*2!==result.count||
       result.names.some(name=>/审批|签名|签字|签章/.test(name))))throw Error('paper copies were not safely linked');
     if(item.name==='工作报事单'&&!['报事事项','现场联系人','重点检查'].every(t=>result.names.includes(t)))throw Error('job form');
     if(item.name==='电梯保养通知'&&!['开始时间','结束时间','保养日期'].every(t=>result.names.includes(t)))throw Error('maintenance times');
     const grouped=item.name==='工程整改进度汇报（集团版）';
     if(grouped){
      if(result.count!==128||result.names.length!==127||new Set(result.names).size!==127||
       !['五方通话点位 5','五方通话测试情况 5','加急销户率','楼栋占比','13 承接查验资料移交 存在问题'].every(t=>result.names.includes(t)))
       throw Error('group report controls '+result.count+'/'+result.names.length);
      mock.groupReport=result.names;
     }
     if(!result.names.every(name=>name.trim())||!grouped&&result.names.length>100)throw Error('invalid field names');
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
  await page.evaluate(()=>{
   mock.controls=mock.dispatch.map((title,i)=>({id:i,tag:'la1-1234abcd-'+i+'~印发通知',title,text:'〔'+title+'〕',cannotEdit:false,
    insertText(s){mock.writes++;this.text=s}}));
   mock.reportValue=t=>mock.controls.find(c=>c.title===t).text;
   letterWordPane.open('edit');
  });
  await page.waitForFunction(()=>document.querySelector('#documentKind').textContent==='印发通知'&&
   document.querySelectorAll('#fields textarea').length===8);
  await set({'机关代字':'示办发','年份':'２０２６','发文序号':'００１２'});
  await assertReport({'机关代字':'示办发','年份':'2026','发文序号':'12'});
  await set({'年份':'20','发文序号':'0'});
  await page.waitForTimeout(280);
  assert.equal(await field('年份').getAttribute('aria-invalid'),'true');
  assert.equal(await field('发文序号').getAttribute('aria-invalid'),'true');
  await assertReport({'年份':'2026','发文序号':'12'});
  await set({'年份':'2027','发文序号':''});
  await assertReport({'年份':'2027','发文序号':'〔发文序号〕'});
  // Read the actual bindings with an independent ZIP reader, outside
  // the packaged engine, and exercise those tags against the Word fixture.
  const data=await page.evaluate(async()=>Array.from(new Uint8Array(await mock.jointDoc.arrayBuffer())));
  const xml=require('node:child_process').execFileSync(process.platform==='win32'?'python':'python3',
   ['-I','-S','-c','import io,sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).read("word/document.xml"))'],
   {input:Buffer.from(data),encoding:'utf8'});
  await page.evaluate(xml=>{
   const raw=new DOMParser().parseFromString(xml,'application/xml');
   const tags=[...raw.getElementsByTagNameNS(mock.ns,'tag')].map(t=>t.getAttributeNS(mock.ns,'val'));
   if(tags.length!==11||tags[0]!==tags[8]||tags[1]!==tags[9]||tags[0]===tags[1])throw Error('joint issuer bindings');
   const issue=raw.getElementsByTagNameNS(mock.ns,'p')[1];
   const aliases=[...issue.getElementsByTagNameNS(mock.ns,'alias')].map(a=>a.getAttributeNS(mock.ns,'val'));
   if(aliases.join('|')!=='机关代字|年份|发文序号'||issue.getElementsByTagNameNS(mock.ns,'jc')[0]?.getAttributeNS(mock.ns,'val')!=='center')
    throw Error('joint dispatch number must have three editable fields directly under the title');
   mock.controls=tags.map((tag,i)=>{
    const title=mock.jointNames[Number(tag.split('~')[0].split('-').at(-1))];
    return {id:i,tag,title,text:'〔'+title+'〕',cannotEdit:false,insertText(s){mock.writes++;this.text=s}};
   });
   letterWordPane.open('edit');
  },xml);
  await page.waitForFunction(()=>document.querySelector('#documentKind').textContent==='印发通知（联合发文）'&&
   document.querySelectorAll('#fields textarea').length===9);
  await set({'发文机关':'示例一处','联合发文机关':'示例二处','发文序号':'００３１'});
  await assertReport({'发文机关':'示例一处','联合发文机关':'示例二处','发文序号':'31'});
  assert.deepEqual(await page.evaluate(()=>[0,1,8,9].map(i=>mock.controls[i].text)),['示例一处','示例二处','示例一处','示例二处']);
  const review=page.locator('#fields .dailyReview');
  const loadReport=async mode=>{
   await page.evaluate(mode=>{
    mock.controls=mock[mode].map((title,i)=>({id:i,tag:'la1-1234abcd-'+i+'~户内整改日报',title,text:'____',cannotEdit:false,
     insertText(s){mock.writes++;this.text=s}}));
    mock.reportValue=t=>mock.controls.find(c=>c.title===t).text;
    letterWordPane.open('edit');
   },mode);
   await page.waitForFunction(mode=>document.querySelector('#documentKind').textContent==='户内整改日报'&&
    document.querySelectorAll('#fields textarea').length===mock[mode].length,mode);
  };
  await page.evaluate(()=>{
   const form=letterWordTemplates.forms.groupReport;
   mock.controls=mock.groupReport.flatMap((title,i)=>Array.from({length:form.positions.get(title)||1},(_,n)=>({
    id:i*2+n,tag:'la1-1234abcd-'+i+'~'+form.kind,title,text:'____',cannotEdit:false,
    insertText(s){mock.writes++;this.text=s}
   })));
   mock.reportValue=t=>mock.controls.find(c=>c.title===t).text;
   letterWordPane.open('edit');
  });
  await page.waitForFunction(()=>document.querySelector('#documentKind').textContent==='工程整改进度汇报（集团版）');
  await set({'累计问题':'25','累计正式销项':'5','累计加急问题':'8','加急累计正式销项':'3','累计加急户数':'3','加急已整户销项':'1','加急施工单位1':'甲组','加急施工单位1未销项':'2'});
  await assertReport({'尚未销项':'20','整体销项率':'20.0%','加急尚未销项':'5','加急施工单位占比':'40.0%','加急销户率':'33.3%'});
  assert.deepEqual(await page.evaluate(()=>mock.controls.filter(c=>c.title==='加急尚未销项').map(c=>c.text)),['5','5']);
  const homeRate=page.getByLabel('加急销户率（自动）',{exact:true});
  assert(await homeRate.evaluate(n=>n.readOnly&&n.value==='33.3%'));
  await set({'五方通话点位 5':'测试西侧','五方通话测试情况 5':'两处待复测'});
  await assertReport({'五方通话点位 5':'测试西侧','五方通话测试情况 5':'两处待复测','尚未销项':'20'});
  await page.evaluate(()=>{
   const kind='承接查验及整改进度汇报',meta=letterWordTemplates.forms.handover;
   mock.controls=mock.handover.flatMap((title,i)=>Array.from({length:meta.positions.get(title)||1},(_,n)=>({
    id:i*2+n,tag:'la1-1234abcd-'+i+'~'+kind,title,text:'____',cannotEdit:false,
    insertText(s){mock.writes++;this.text=s}
   })));
   mock.reportValue=t=>mock.controls.find(c=>c.title===t).text;
   letterWordPane.open('edit');
  });
  await page.waitForFunction(()=>document.querySelector('#documentKind').textContent==='承接查验及整改进度汇报');
  await set({'汇报月份':'2','汇报日期':'18','累计问题':'26','累计正式销项':'6','施工单位1':'甲组','施工单位1未销项':'7'});
  await assertReport({'尚未销项':'20','整体销项率':'23.1%','施工单位占比':'35.0%'});
  assert.deepEqual(await page.evaluate(()=>['汇报月份','汇报日期','尚未销项'].map(t=>mock.controls.filter(c=>c.title===t).map(c=>c.text))),
   [['2','2'],['18','18'],['20','20']]);
  await page.evaluate(()=>{mock.controls.filter(c=>c.title==='尚未销项')[1].text='已手改'});
  await field('累计正式销项').fill('7');
  await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('已改变'));
  await assertReport({'累计正式销项':'6','尚未销项':'20'});
  await page.click('#reloadFields');await page.click('#reloadFields');
  await page.waitForFunction(()=>!letterWordPane.syncState().pending&&!letterWordPane.syncState().unsent&&document.querySelector('#fields .conflict'));
  await page.evaluate(()=>{mock.inserted=false;letterWordPane.open('new:户内整改日报')});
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
  // One synthetic legacy notice, without a template or content controls.
  // Use the packaged reader for both the original and each altered copy.
  const notice=['甲局、乙局关于印发','《巡查办法》的通知','国办发〔2025〕41号','各站：','请执行。','甲局','乙局','2025年2月6日'];
  const proof=await page.evaluate(lines=>{
   const read=(rows,change=x=>x,host=rows)=>letterWordTemplates.originalFields(
    change(mock.doc(rows.map(v=>mock.para(v).replace(/\n/g,'</w:t><w:br/><w:t>')).join(''))),host);
   const joint=read(lines);
   const labelled=read([...lines.slice(0,2),'文号：'+lines[2],'主送机关：各站：',...lines.slice(4)]);
   const split=read(['甲局、乙局关于印发《巡','查办法》的通知',...lines.slice(2)]);
   const soft=read([lines.slice(0,2).join('\n'),...lines.slice(2,5),lines.slice(5).join('\n')]);
   const picture=read(lines,xml=>xml.replace('请执行。</w:t>','请执行。</w:t><w:drawing/>'));
   const marker=read(lines,xml=>xml
    .replace(mock.para(lines[2]),mock.para(lines[2]).replace('<w:p>','<w:p><w:bookmarkStart w:id="3" w:name="LA_dispatchGeneratedFixedYear"/>')
     .replace('</w:p>','<w:bookmarkEnd w:id="3"/></w:p>')));
   const bad=read([...lines.slice(0,6),'丙局',lines[7]]);
   return {
    kind:joint.kind,links:joint.fields.filter(f=>f.field==='agency').map(f=>f.targets.map(t=>t.index)),
    number:joint.fields.find(f=>f.field==='issue')?.value,
    labelled:labelled.fields.filter(f=>['issue','recipient'].includes(f.field)).map(f=>[f.value,f.targets[0].full]),
    title:split.fields.filter(f=>f.field==='file').map(f=>f.value),soft:soft.kind,
    blocked:[bad,picture,read([...lines,lines[2]]),read(lines,x=>x,lines.slice(1))].map(r=>r.fields.length),
    protected:marker.fields.some(f=>f.readOnly&&f.value===lines[2]),
    ordinary:read(['工作联系函','主题：现场核对','致：各站',...lines]).kind,
    letter:read([lines[0],'《巡查办法》的函',...lines.slice(2)]).kind
   };
  },notice);
  assert.equal(proof.kind,'印发通知（联合发文）');assert.equal(proof.soft,proof.kind);
  assert.deepEqual(proof.links,[[0,5],[0,6]]);assert.equal(proof.number,notice[2]);
  assert.deepEqual(proof.labelled,[[notice[2],false],['各站',false]]);
  assert.deepEqual(proof.title,['巡','查办法']);assert.deepEqual(proof.blocked,[0,0,0,0]);
  assert(proof.protected);assert.equal(proof.ordinary,'工作联系函');assert(!proof.letter.includes('印发通知'));
  await page.evaluate(lines=>mock.set(lines),notice);
  await reload(()=>{});
  await page.waitForFunction(()=>document.querySelector('#documentKind').textContent==='印发通知（联合发文）');
  const author=page.getByLabel(/^发文机关/),partner=page.getByLabel(/^联合发文机关/);
  const issueNumber=page.getByLabel('发文字号',{exact:true});
  const noticeWrites=()=>page.evaluate(()=>mock.writes),beforeWrites=await noticeWrites();
  const settled=()=>page.waitForFunction(()=>!letterWordPane.syncState().pending);
  await author.fill('丁局');await settled();
  assert.equal(await noticeWrites(),beforeWrites+2);
  await author.evaluate(el=>el.dispatchEvent(new Event('input',{bubbles:true})));await settled();
  assert.equal(await noticeWrites(),beforeWrites+2);
  await issueNumber.fill('');await settled();assert.equal(await noticeWrites(),beforeWrites+2);
  await issueNumber.fill('国办发〔2025〕第0041号');await settled();assert.equal(await noticeWrites(),beforeWrites+2);
  await issueNumber.fill('国办发〔2025〕42号');await settled();
  await partner.fill('戊局');await settled();
  await page.getByLabel('印发文件名',{exact:true}).fill('巡查规定');await settled();
  assert.equal(await noticeWrites(),beforeWrites+6);
  // A picture added in Word after recognition must block BOTH related writes.
  await page.evaluate(()=>{
   const sign=mock.targets[6];
   sign.getOoxml=()=>({value:mock.doc(mock.para(sign.text).replace('</w:r>','<w:drawing/></w:r>'))});
  });
  await partner.fill('己局');await page.waitForSelector('#fields .conflict');
  assert.equal(await noticeWrites(),beforeWrites+6);
  assert.deepEqual(await page.evaluate(()=>mock.targets.map(p=>p.text)),
   ['丁局、戊局关于印发','《巡查规定》的通知','国办发〔2025〕42号','各站：','请执行。','丁局','戊局','2025年2月6日']);
  assert.deepEqual(errors,[]);
  console.log('Word daily form: balances, ratios, urgent, sales, trades, zero, missing values and concurrent changes passed');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
