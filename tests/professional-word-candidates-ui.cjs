'use strict';
// New small, independently runnable synthetic fixture; no user files or network.
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const html=process.argv[2],channel=process.argv[3]||'chrome';

 const options={headless:true};
 if(process.env.LETTER_GENERAL_TEST_CHROMIUM){options.executablePath=process.env.LETTER_GENERAL_TEST_CHROMIUM;options.args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']}
 else options.channel=channel;
 const browser=await chromium.launch(options);
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1420,height:960}}),errors=[],requests=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push('external')});p.on('dialog',d=>d.accept());
  await p.goto(pathToFileURL(require('node:path').resolve(html)).href+'#editor');
  await p.evaluate(async()=>{await songReady;await document.fonts.ready;restore({...defaults(),org:'虚构甲单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',subject:'虚构术语验证函',date:'2027-02-03',signDate:'2027-02-03',seq:'007',embed:false});render()});
  const field=p.locator('#body'),hint=p.locator('#body+.letterCompletion');
  const say=async text=>{await field.fill('');await field.focus();await p.keyboard.insertText(text)};
  assert.equal(await p.evaluate(()=>letterGeneralOfficeLexicon.stats().loaded),false);
  await say('消');await hint.waitFor({state:'visible'});
  assert.equal(await field.inputValue(),'消');
  assert.equal(await hint.getAttribute('data-candidate-source'),'word');
  assert.match(await hint.innerText(),/专业联想：防/);
  assert.equal(await hint.locator('.letterCompletionAlternatives button').count(),3);
  assert.equal(await p.evaluate(()=>letterGeneralOfficeLexicon.stats().loaded),false,'single Han must not initialize general dictionary');
  const singleSaved=await p.evaluate(async()=>{const b=await docx(model());const doc=await wordSource.open(new File([b],'虚构单字.docx'));try{return doc.body.map(x=>x.text()).join('\n')}finally{wordLetter.release(doc)}});
  assert(singleSaved.includes('消')&&!singleSaved.includes('消防')&&!singleSaved.includes('消除'));
  const singlePrinted=execFileSync('pdftotext',['-','-'],{input:await p.pdf({format:'A4',printBackground:true}),maxBuffer:1048576}).toString().replace(/\s/g,'');
  assert(singlePrinted.includes('消')&&!singlePrinted.includes('消防')&&!singlePrinted.includes('消除'));
  await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'消防');
  await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');assert.equal(await field.inputValue(),'消');
  await say('消');await hint.waitFor({state:'visible'});
  await hint.getByRole('button',{name:'采纳备选文字 除'}).click();assert.equal(await field.inputValue(),'消除');
  await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');assert.equal(await field.inputValue(),'消');
  await say('渗');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/专业联想：漏/);
  await p.keyboard.press('Escape');assert(await hint.isHidden());
  for(const text of ['你','消息消','姓名消','2027消']){await say(text);await p.waitForTimeout(200);assert(await hint.isHidden(),text)}
  await field.fill('');await field.focus();
  await field.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''})));
  await p.keyboard.insertText('消');await p.waitForTimeout(250);assert(await hint.isHidden());
  await field.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'消'})));
  await hint.waitFor({state:'visible'});assert.equal(await hint.getAttribute('data-candidate-source'),'word');
  await say('消防');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/系统/);assert.equal(await hint.getAttribute('data-candidate-source'),'dictionary');
  // Existing two-character professional term has strict precedence even after general lookup.
  await say('绩效考核制');await hint.waitFor({state:'visible'});assert.match(await hint.innerText(),/开放术语：度/);assert.equal(await hint.getAttribute('data-candidate-source'),'general');
  assert.equal(await field.inputValue(),'绩效考核制');
  assert.doesNotMatch(await p.textContent('#sheets'),/绩效考核制度/);
  const saved=await p.evaluate(async()=>{
   const b=await docx(model());const doc=await wordSource.open(new File([b],'虚构术语.docx'));
   try{return doc.body.map(x=>x.text()).join('\n')}finally{wordLetter.release(doc)}
  });
  assert(saved.includes('绩效考核制'));assert(!saved.includes('绩效考核制度'));
  const pdf=await p.pdf({format:'A4',printBackground:true});
  const printed=execFileSync('pdftotext',['-','-'],{input:pdf,maxBuffer:1024*1024}).toString().replace(/\s/g,'');
  assert(printed.includes('绩效考核制'));assert(!printed.includes('绩效考核制度'));
  await say('消防联动控制');await hint.waitFor({state:'visible'});
  assert.match(await hint.innerText(),/开放术语：盘/);assert.equal(await hint.getAttribute('data-candidate-source'),'general');
  await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'消防联动控制盘');
  await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');assert.equal(await field.inputValue(),'消防联动控制');
  await say('系统管');await hint.waitFor({state:'visible'});assert.equal(await hint.getAttribute('data-candidate-source'),'general-shared');assert.match(await hint.innerText(),/共同补全：理/);await p.keyboard.press('Escape');assert(await hint.isHidden());
  await say('绩效');await p.waitForTimeout(400);assert(await hint.isHidden(),'general two-character prefix must not guess');
  // Full input-entry proof, including five intentionally abstained anchors.
  const reviewed={"给":["水","排水","予"],"供":["电","水","配电","暖","应"],"配":["电","套","置","合"],"门":["窗","禁","锁","框","扇"],"窗":["户","框","扇","台","边"],"墙":["体","面","砖","板"],"地":["坪","面","下","漏"],"屋":["面","顶","檐"],"防":["水","火","护","冻","堵"],"漏":["水","电","点","项"],"泵":["房","站","组","体"],"井":["道","盖","壁"],"阀":["门","组","体","位"],"管":["道","线","井","理","网"],"强":["电","度","制"],"弱":["电","电井","电系统"],"监":["控","测","理","督"],"控":["制","制柜","制器"],"装":["修","饰","置","配"],"设":["备","施","计","置"],"施":["工","工方","工单位","工方案"],"验":["收","证","算"],"收":["尾","口","房","集","悉"],"移":["交","位","除","动"],"交":["付","接","底"],"清":["理","单","洗","运","点"],"查":["验","明","阅","看"],"复":["查","核","验","测","位"],"检":["查","修","验","测","定"],"报":["告","修","备","送"],"请":["协助","核实","确认","配合","示"],"建":["议","设","筑","档"],"议":["题","程"],"协":["调","助","商","同"],"调":["试","整","度","节"],"问":["题","询"],"处":["理","置"],"理":[],"安":["全","装","排","置"],"全":[],"风":["险","机","管","口","量"],"排":["水","查","污","风"],"消":["防","除","耗","毒"],"渗":["漏","漏水","水","透"],"电":["梯","气","源","缆","表"],"水":["表","泵","管","井","位"],"整":["改","理","修"],"改":["造","善","进","动","正"],"核":["实","查","对","验"],"修":["复","缮","改","理"],"通":["风","道","行","电","知"],"工":["程","作","序","期","艺"],"热":["水","源","量","交换"],"冷":["凝","却","水","媒"],"湿":["度","区","润"],"干":[],"保":["温","护","修","养","洁"],"温":["度","控","差"],"层":[],"砂":["浆","石","砾"],"石":["材","膏","板"],"玻":["璃","璃门","璃窗"],"线":["路","缆","槽","管"],"缆":[],"机":["房","械","电","组","柜"],"房":["屋","间","修","门"],"燃":["气","烧","料"],"雨":["水","棚"],"污":["水","染","物"]};
  let hits=0;
  for(const [prefix,options] of Object.entries(reviewed)){
   await say(prefix);
   if(options.length){
    await hint.waitFor({state:'visible'});
    assert.equal(await hint.getAttribute('data-candidate-source'),'word',prefix);
    assert.equal(await field.inputValue(),prefix);
    assert.match(await hint.innerText(),new RegExp('专业联想：'+options[0]));
    assert.deepEqual(await hint.locator('.letterCompletionAlternatives button').allTextContents(),options.slice(1),prefix);
    hits++;
   }else{await p.waitForTimeout(250);assert(await hint.isHidden(),prefix)}
  }
  assert.equal(hits,64);
  for(const prefix of ['供','给','设','施','协','监']){
   await say(prefix);await hint.waitFor({state:'visible'});await p.keyboard.press('Tab');
   assert.equal(await field.inputValue(),prefix+reviewed[prefix][0],prefix);
   await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');assert.equal(await field.inputValue(),prefix);
  }
  for(const text of ['手机号，供','金额　给','未知施','消息设','账号，监','2027协','检查门','现场检查门']){
   await say(text);await p.waitForTimeout(250);assert(await hint.isHidden(),text);
  }
  const topicCases=[["集水井现场检查水","泵"],["抄表，需水","表"],["管网，现场检查水","管"],["读卡，核查门","禁"],["门窗安装，核查门","窗"],["锁芯，核查门","锁"],["传感器，核实控","制器"],["配电柜，检查控","制柜"],["饰面，检查收","口"],["完工，核查收","尾"],["值班，需交","接"],["业主收房，需交","付"],["施工图纸，需交","底"],["设备故障，需检","修"],["送样，需检","验"],["检测报告，需检","测"],["设备故障，需报","修"],["工作总结，需报","告"],["报备流程，需报","备"],["排烟，核查风","机"],["安全隐患，核查风","险"],["通风管道，核查风","管"],["保修期，需保","修"],["节能，需保","温"],["保养记录，需保","养"],["环境卫生，需保","洁"],["户内维修，需房","修"],["房屋质量，需房","屋"],["降雨，发现渗","漏水"]],originalOrder=[["渗","漏"],["水","表"],["门","窗"],["控","制"],["收","尾"],["交","付"],["检","查"],["报","告"],["风","险"],["保","温"],["房","屋"],["关于水","表"],["现场检查水","表"],["集水井与抄表，需水","表"],["读卡与门窗安装，核查门","窗"],["设备故障与工作总结，需报","告"],["排烟与安全隐患，核查风","险"],["保修期与节能，需保","温"]];
  for(const [input,preferred] of [...topicCases,...originalOrder]){
   await say(input);await hint.waitFor({state:'visible'});
   assert.equal(await hint.getAttribute('data-candidate-source'),'word',input);
   assert.match(await hint.innerText(),new RegExp('专业联想：'+preferred));
   assert.equal(await field.inputValue(),input);
   const alternatives=await hint.locator('.letterCompletionAlternatives button').allTextContents();
   assert.deepEqual([preferred,...alternatives].sort(),[...reviewed[input.slice(-1)]].sort(),input+' exact existing options');
  }
  for(const input of ['姓名集水井，需水','房号，排烟，核查风','金额，保修期，需保','2027抄表，需水','读卡，检查门']){
   await say(input);await p.waitForTimeout(250);assert(await hint.isHidden(),input);
  }
  console.log('Actual contextual candidate rank: 29 explicit domain cases, 18 neutral/conflict cases; candidates unchanged, private contexts rejected.');
  console.log('Actual editor matrix: 64/69 committed single Han matched; five intentional abstentions, ordered alternatives, keyboard acceptance, undo, no private contexts.');
  // Predeclared 53-case cross-template challenge, frozen before ranker changes.
  const doubleChallenge=JSON.parse(fs.readFileSync(require('node:path').join(__dirname,'fixtures/professional-double-topic-v1.json'),'utf8'));
  assert.equal(doubleChallenge.length,53);
  let positives=0,controls=0,rejected=0;
  for(const test of doubleChallenge){
   assert(await p.evaluate(kind=>projectUI.choose(kind,null,true),test.kind),'actual template '+test.kind);
   const actualField=p.locator(test.kind==='工作联系函'?'#body':'#docBody'),actualHint=p.locator(test.kind==='工作联系函'?'#body+.letterCompletion':'#docBody+.letterCompletion');
   await actualField.fill('');await actualField.focus();await p.keyboard.insertText(test.input);
   if(test.mode==='abstain'){await p.waitForTimeout(250);assert(await actualHint.isHidden(),test.input);rejected++;continue}
   await actualHint.waitFor({state:'visible'});
   const candidate=await actualHint.locator('.letterCompletionText').textContent();
   assert(candidate.endsWith('：'+test.expected[0]),test.kind+' '+test.input+' '+candidate);
   assert.equal(await actualField.inputValue(),test.input);
   if(test.group==='explicit-double-topic')positives++;else controls++;
  }
  assert.equal(positives,28);assert.equal(controls,13);assert.equal(rejected,12);
  // Actual structured document field acceptance and native undo.
  assert(await p.evaluate(()=>projectUI.choose('专题报告',null,true)));
  const structured=p.locator('#docBody'),structuredHint=p.locator('#docBody+.letterCompletion');
  await structured.fill('');await structured.focus();await p.keyboard.insertText('底坑积水，需电梯');await structuredHint.waitFor({state:'visible'});
  assert.match(await structuredHint.innerText(),/专业联想：底坑/);
  assert.equal(await structured.inputValue(),'底坑积水，需电梯');
  assert.doesNotMatch(await p.textContent('#sheets'),/需电梯底坑/);
  await p.keyboard.press('Tab');assert.equal(await structured.inputValue(),'底坑积水，需电梯底坑');
  await p.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');assert.equal(await structured.inputValue(),'底坑积水，需电梯');
  // Explicit multi-topic/weak conflict and nested topic cases. Examples
  // include the earlier revealed blind failures, not the new held-out set.
  assert(await p.evaluate(()=>projectUI.choose('工作联系函',null,true)));
  for(const [input,want] of [['现场同时需保养设备并校准门机参数，需电梯','井道'],['联动逻辑与疏散路径均需核实，核查消防','系统'],['接口漏水与立管位置均待复查，检查排水','管道'],['井道最下部积水待处理，检查电梯','底坑'],['井道底部积水及导轨损伤，核查电梯','井道'],['立管接口，核查排水','立管'],['消防联动系统，核查消防','联动'],['验收资料，需工程','资料'],['不涉及底坑积水，核查电梯','井道']]){
   await say(input);await hint.waitFor({state:'visible'});assert((await hint.locator('.letterCompletionText').textContent()).endsWith('：'+want),input);assert.equal(await field.inputValue(),input);
  }
  for(const [input,want] of [['暂无污水泵及泵组作业，仅常规查看，检查排水','管道'],['目前不要求进度汇报，仅核查相关情况，检查整改','措施'],['尚未安排保养计划，核查电梯','井道'],['暂缓联动试验，核查消防','系统'],['未计划集水井，核查排水','管道'],['不再实施堵漏方案，核查渗漏','水'],['停止安排移交清单，核查工程','整改'],['没有安排进度汇报，核查整改','措施'],['未完成，核查整改','进度'],['尚未完成，核查整改','进度'],['暂未完成，核查整改','进度'],['已完成，核查整改','进度']]){
   await say(input);await hint.waitFor({state:'visible'});assert((await hint.locator('.letterCompletionText').textContent()).endsWith('：'+want),input);assert.equal(await field.inputValue(),input);
  }
  for(const [input,want] of [['漏点定位及维修处理均需明确，核查渗漏','水'],['保养计划及其他事项均需明确，核查电梯','井道'],['联动试验与其他事项均待明确，核查消防','系统'],['其他事项和立管位置均应明确，核查排水','管道'],['分别时间表及其他事项，核查整改','措施'],['保养计划及维保记录均需明确，核查电梯','维保'],['归档资料与竣工文件均需明确，核查工程','资料'],['具体漏点，处理渗漏','点'],['井道底部积水，核查电梯','底坑']]){
   await say(input);await hint.waitFor({state:'visible'});assert((await hint.locator('.letterCompletionText').textContent()).endsWith('：'+want),input);assert.equal(await field.inputValue(),input);
  }
  console.log('Actual explicit parallel unknown item preserves original default; same-topic list, neutral invocation and compound remain usable.');
  console.log('Actual action-negation variants preserve default, unfinished/completed progress status still ranks correctly.');
  console.log('Actual weak/strong conflict cancellation, nested compound evidence and explicit negation PASS.');
  console.log('Actual 53-case cross-template double-word matrix: 28 explicit first choices, 13 neutral/conflict original defaults, 12 protected abstentions; structured-field Tab/native undo PASS.');
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  console.log('Actual offline editor: single Han alternatives, Tab/click/Esc/undo, synthetic composition gating, rejected sensitive prefixes, existing professional/general candidates and Word/PDF exclusion PASS');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
