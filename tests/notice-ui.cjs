// Test the complete editor path with synthetic, offline-only data.
'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict'),path=require('node:path');
const fs=require('node:fs/promises'),os=require('node:os');
(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'workflow-'));
 const browser=await chromium.launch({channel:process.argv[3]||'chrome',headless:true});
 try{
  const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:960},colorScheme:'dark'});
  const errors=[],dialogs=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error('Editor error',e.message)});
  p.on('dialog',d=>{dialogs.push(d.message());return d.accept()});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.setDefaultTimeout(7000);
  await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.localCopy=s}}}));
  const ready=()=>p.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)});
  const choose=async k=>{assert(await p.evaluate(k=>projectUI.choose(k),k));await ready()};
  const data=()=>p.evaluate(()=>projectUI.active?projectUI.get():getDraft());
  const open=async d=>{assert(await p.evaluate(d=>projectUI.openDraft(d),d));await ready()};
  const mark=async(cmd)=>{await p.click('#previewTools [data-action="'+cmd+'"]');await ready()};
  const save=async(id,name)=>{
   const wait=p.waitForEvent('download',{timeout:10000});await p.click(id);
   const target=path.join(dir,name);await (await wait).saveAs(target);return target;
  };
  const drag=async(selector,text,n=0)=>{
   const loc=p.locator(selector).filter({hasText:text}).first();await loc.scrollIntoViewIfNeeded();
   await loc.evaluate((el,[s,n])=>{
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),r=document.createRange();
    let i=-1;for(let j=0;j<=n;j++)i=el.textContent.indexOf(s,i+1);
    if(i<0)throw Error('no such text: '+s);
    let cur=0,start=false;
    for(let t;t=walker.nextNode();){
     if(!start&&cur+t.length>i){r.setStart(t,i-cur);start=true}
     if(cur+t.length>=i+s.length){r.setEnd(t,i+s.length-cur);break}
     cur+=t.length;
    }
    if(r.toString()!==s)throw Error('bad range');
    const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
    el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
   },[text,n]);
   await p.waitForSelector('#previewTools:not([hidden])');
  };
  const shot=async label=>{if(process.env.NOTICE_PROOF)await p.screenshot({path:path.join(process.env.NOTICE_PROOF,label+'.png')})};
  await p.goto(pathToFileURL(process.argv[2]).href+'#editor');await ready();
  assert(await p.evaluate(async()=>getComputedStyle(document.body).fontFamily.includes('Letter Song')&&(await document.fonts.load('16px "Letter Song"','通知')).length>0));
  const cdp=await p.context().newCDPSession(p);
  await cdp.send('DOM.enable');await cdp.send('CSS.enable');
  const {root}=await cdp.send('DOM.getDocument');
  const first=(await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#quickTypes button'})).nodeId;
  const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId:first});
  console.log('Type rail glyphs:',JSON.stringify(fonts));assert(fonts.some(f=>f.glyphCount>=5&&(!/Liberation Sans|Arial|DejaVu Sans/.test(f.familyName)||f.isCustomFont)));
  await cdp.detach();
  await p.fill('#subject','关于例行巡查的函');await p.fill('#to','示例部门');await p.fill('#body','请核对现场，核对现场后反馈。');await ready();
  await drag('#sheets .para','核对现场',1);await mark('bold');await mark('color');await mark('underline');
  assert.deepEqual((await data()).marks.body,[[6,10,3,'FF0000']]);await shot('letter-selection');
  const doc=await save('#export','test.docx');
  await p.setInputFiles('#pickWord',doc);await p.waitForSelector('#wordPanel:not([hidden])');
  await drag('#wordPaper [data-ref]','核对现场',0);await mark('color');
  const copy=await save('#saveWord','copy.docx');
  assert.notDeepEqual(await fs.readFile(doc),await fs.readFile(copy));
  await p.evaluate(()=>{const input=document.createElement('input');input.type='file';input.id='inspectDoc';input.hidden=true;document.body.append(input)});
  await p.setInputFiles('#inspectDoc',copy);
  assert.equal(await p.evaluate(async()=>(await wordSource.open($('inspectDoc').files[0])).fields.flatMap(t=>t.units)
    .filter(u=>u.style.color==='FF0000').map(u=>u.original).join('').split('核对现场').length-1),2);
  // The second occurrence already has its own original bold, underline and color.
  await drag('#wordPaper [data-ref]','核对现场',1);await mark('replace');
  assert.equal(await p.textContent('#wordBefore'),'核对现场');
  assert.match(await p.textContent('#wordReplaceWhere'),/约在第 .+ 页/);
  await p.fill('#wordAfter','先不开工');
  await p.keyboard.press('Escape');
  assert((await p.textContent('#wordPaper')).includes('请核对现场，核对现场后反馈。'));
  await drag('#wordPaper [data-ref]','核对现场',1);await mark('replace');
  await p.fill('#wordAfter','核对交付标准');await shot('only-selected');
  await p.click('#wordReplaceApply');
  assert((await p.textContent('#wordPaper')).includes('请核对现场，核对交付标准后反馈。'));
  const revised=await save('#saveWord','one-word-selection.docx');
  await p.setInputFiles('#inspectDoc',revised);
  const checked=await p.evaluate(async()=>{
   const m=await wordSource.open($('inspectDoc').files[0]);
   const t=m.fields.find(t=>t.value.includes('核对交付标准'));
   return [t.value,t.units.filter(u=>u.style.bold&&u.style.underline&&u.style.color==='FF0000').map(u=>u.original).join('')];
  });
  assert.deepEqual(checked,['请核对现场，核对交付标准后反馈。','核对交付标准']);
  await p.click('#wordReplaceUndo');
  assert((await p.textContent('#wordPaper')).includes('请核对现场，核对现场后反馈。'));
  await p.click('#revertDoc');
  console.log('Preview drag, repeated text, combined styles, original DOCX and revised copy verified.');
  await p.reload();await ready();
  for(const kind of ['对外通知','公告']){
   await choose(kind);const end=kind==='公告'?'的公告':'的通知';
   assert.equal(await p.textContent('#topicEnd'),end);await p.fill('#topicName','临时检修');
   assert.equal((await data()).title,'关于临时检修'+end);
   await p.fill('#topicName','关于临时检修'+end+'：');assert.equal((await data()).title,'关于临时检修'+end);
   await p.fill('#docBody','巡查巡查，先复核，后反馈。');await p.fill('#docIssuer','示例单位');await ready();
   await drag('#sheets .docP','巡查',1);await mark('color');await mark('bold');
   assert.deepEqual((await data()).marks.body,[[2,4,1,'FF0000']]);
   await drag('#sheets .docP','临时检修');await mark('underline');
   const draft=await data();assert.deepEqual(draft.marks.title,[[2,6,2,'']]);
   await open(draft);assert.equal(await p.locator('#sheets .textMark').count(),2);
   await p.click('#titleMode');await p.fill('#docTitle','施工调整说明');
   await open({...await data(),title:'施工调整说明'});assert.equal(await p.inputValue('#docTitle'),'施工调整说明');assert(await p.isVisible('#docTitle'));
  }
  await choose('会议通知');await p.fill('#docTitle','示例部门月度会议通知');await p.fill('#docIssuer','示例部门');
  await p.fill('#meetWhen','2024-02-27 14:00');await p.fill('#meetCalendar','2024-02-29');await p.locator('#meetCalendar').dispatchEvent('change');
  assert.equal(await p.inputValue('#meetWhen'),'2024年2月29日（星期四）14:00');
  await p.fill('#meetVenue','测试会议室');await p.fill('#meetAttendees','甲、乙');await p.fill('#agenda-0','甲方审核');await p.fill('#agenda-1','乙方审核');await ready();
  await drag('#sheets .docP','乙方审核');await mark('color');
  await p.locator('#meetAgenda button').filter({hasText:'上移'}).nth(1).click();await ready();
  assert.equal(await p.innerText('#sheets .textMark'),'乙方审核');assert.match((await data()).body,/1\. 乙方审核\n2\. 甲方审核/);
  await p.click('#meetAgenda > button');await p.fill('#agenda-5','补充事项');await ready();
  await open(await data());assert.equal(await p.inputValue('#agenda-5'),'补充事项');
  await shot('meeting');
  // Compare the active writer to the full formatted document. Exercise both
  // list boundaries, repeated edits, blank rows and a multi-line header.
  const contact=await data();
  const prev=await p.evaluate(()=>{
   const m=projectDocs.meetingNotice;
   const q={...m.defaults(),intro:'例稿\n请查收',venue:'虚构地点',when:'月度交流会第一组和第二组请在当日下午分批到场',
    agenda:Array.from({length:12},(_,i)=>'事项'+(i+1)),rules:['签到','请准备材料','']};
   const d=projectDocs.blank(m.kind);d.body=m.compose(q);
   if(!projectUI.openDraft(d,true))return false;
   const edit=(key,i,value)=>{
    const field=$(key+'-'+i);field.value=value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
    q[key][i]=value.replace(/\n+/g,' ');
    if($('docBody').value!==m.compose(q))throw Error('stale notice row '+key+i);
   };
   edit('agenda',9,'试');edit('agenda',9,'试验');edit('agenda',9,'试验𠮷');edit('agenda',9,'');
   edit('rules',2,'复查');edit('rules',2,'复查资料');edit('rules',2,'复查\n归档');
   edit('agenda',0,'首项');edit('agenda',0,'首项待核');
   $('meetVenue').value=q.venue='合成新地点';
   $('meetVenue').dispatchEvent(new Event('input',{bubbles:true}));
   edit('agenda',0,'首项待核验');
   const expected=m.compose(q),stale=$('agenda-0');
   $('meetEdit').click();
   if(stale.isConnected||$('meetRules').firstChild||$('meetAgenda').firstChild||$('meetVenue').value)return false;
   if($('docBody').value!==expected)return false;
   $('meetEdit').click();
   stale.value='迟到的旧输入';stale.dispatchEvent(new Event('input',{bubbles:true}));
   return $('agenda-0')!==stale&&$('agenda-0')?.value===q.agenda[0]&&$('meetVenue').value===q.venue&&
    projectUI.get().body===expected;
  });
  assert(prev,'reset or repeated numbering failed');
  await open(contact);await ready();
  assert.equal(await p.inputValue('#agenda-5'),'补充事项');
  await open({...await data(),body:'旧稿原样保留',marks:undefined});assert(await p.isVisible('#docBody'));assert.equal(await p.inputValue('#docBody'),'旧稿原样保留');
  assert.equal(await p.locator('#meetRules *,#meetAgenda *').count(),0);
  assert.equal(await p.inputValue('#meetVenue'),'');
  await choose('会议纪要');await open({...await data(),rows:[['复查事项','示例部门','三日内']]});
  await drag('#sheets .docGrid td','复查事项');await mark('bold');assert.deepEqual((await data()).marks['rows.0.0'],[[0,4,1,'']]);
  console.log('Titles, existing drafts, meeting dates, list marks and grid cells passed.');
  await choose('整改通知书');await p.fill('#docBody','已有原文');await p.selectOption('#rectCase','0');
  await p.fill('#rectScript','保留手写提醒');await p.fill('#rectPlace','示例墙面');
  await p.selectOption('#rectTone','revisit');await p.fill('#rectScript','保留跟进文案');await p.click('#rectAddCase');
  const d=await data();assert.match(d.body,/^已有原文\n示例墙面/);assert(d.rect.review&&d.rect.actions&&!d.rect.due);
  await p.click('#rectAddCase');assert.equal((await data()).body,d.body);
  await open(d);assert.equal(await p.inputValue('#rectScript'),'保留跟进文案');await p.selectOption('#rectTone','message');
  await p.click('#rectCopy');assert.equal(await p.evaluate(()=>window.localCopy),'保留手写提醒');
  assert(!((await p.innerText('#sheets')).includes('保留手写提醒')));await shot('rectification');
  await choose('计划停电通知');await p.fill('[data-sheet=schedule]','今晚');await p.fill('[data-sheet=site]','示例楼');await ready();
  await drag('#sheets .docP','时间安排：今晚');await mark('color');
  await drag('#sheets .docP','今晚');await mark('clear');
  assert.equal(await p.innerText('#sheets .textMark'),'时间安排：');
  await p.click('#wfAddItem');await p.locator('#noticeItems textarea').last().fill('增补的注意事项');await p.click('#wfCopy');
  assert((await p.evaluate(()=>window.localCopy)).includes('增补的注意事项'));await shot('property');
  await choose('户内整改日报');await p.fill('[data-daily=total]','12331');await p.fill('[data-daily=closed]','123');await ready();
  await drag('#sheets .docP','12208');await mark('bold');await mark('color');
  const preserved=await data();await open(preserved);assert.equal(await p.innerText('#sheets .textMark'),'12208');
  await p.fill('[data-daily=closed]','124');await ready();assert.equal(await p.textContent('#dailyOpen'),'12207');
  assert.equal(await p.locator('#sheets .textMark').count(),0);
  console.log('Rectification, generated mixed runs, calculated and changed daily values passed.');
  await p.fill('[data-daily=month]','2');await p.fill('[data-daily=day]','28');
  await p.click('.dailyCarry summary');await p.fill('#dailyRollYear','2024');await p.click('#dailyRoll');await ready();
  assert.equal((await data()).daily.day,'29');assert.equal((await data()).daily.passed,'');
  await p.fill('[data-daily=added]','10');await p.fill('[data-daily=passed]','4');await ready();
  assert.match(await p.innerText('#dailyReview'),/12341/);await p.click('#dailyApply');await ready();
  assert.equal(await p.textContent('#dailyOpen'),'12213');assert.match(await p.innerText('#dailyDelta'),/未销项 \+6 条/);
  await shot('followup');
  await p.fill('[data-daily=project]','另一个示例园区');await ready();
  assert.equal(await p.isDisabled('#dailyApply'),true);assert.match(await p.innerText('#dailyDelta'),/不连续/);
  await p.click('#dailyUnlink');await ready();assert.equal((await data()).daily.previous,null);
  await choose('对外通知');
  await open({...await data(),title:'关于版本甲的通知',body:'示例园区的现稿',issuer:'示例中心',marks:undefined});
  // Common sign-offs are shortcuts. Neither translating nor navigating to
  // the picker may replace a custom issuer or the draft's original text.
  const signOffDraft=await data();
  assert(await p.isVisible('#centerPicker'));
  assert.equal(await p.textContent('#centerPicker>span'),'常用落款单位');
  const options=await p.locator('#centerChoice option').evaluateAll(list=>list.map(o=>o.value));
  assert(options.length>1&&options[0]==='');
  for(const ui of ['zh-Hant-HK','zh-Hant-MO','zh-Hant-TW','en-GB','en-US','en-SG','pt-MO','zh-Hans-CN']){
   const label=await p.evaluate(tag=>{
    letterAppLocale.setUI(tag);
    return letterAppLocale.text('project.centre');
   },ui);
   assert.equal(await p.evaluate(()=>letterAppLocale.get().ui),ui);
   assert.equal(await p.textContent('#centerPicker>span'),label);
   assert.deepEqual(await p.locator('#centerChoice option').evaluateAll(list=>list.map(o=>o.value)),options);
   await p.click('#jumpToggle');
   await p.locator('#jumpMenu').getByRole('button',{name:label,exact:true}).click();
   assert(await p.evaluate(()=>document.activeElement===$('centerChoice')));
   assert.equal(await p.inputValue('#centerChoice'),'');
   assert.deepEqual(await data(),signOffDraft);
  }
  console.log('Notice sign-off shortcut and jump menu preserved custom issuer in eight locales.');
  await p.click('#shelfButton');await p.click('#shelfSave');await p.click('#shelfClose');
  await p.click('#fresh');await p.fill('#topicName','版本乙');await p.fill('#docBody','第二份通知');
  await p.click('#shelfButton');await p.fill('#shelfFind','版本甲');await shot('shelf');
  await p.locator('#shelfList li').first().getByRole('button',{name:'恢复'}).click();await ready();
  assert.equal((await data()).body,'示例园区的现稿');
  await p.click('#shelfButton');await p.fill('#shelfFind','版本乙');
  assert.equal(await p.locator('#shelfList li').count(),1);await p.click('#shelfClose');
  const checks=await p.evaluate(()=>{
   const d=projectDocs.blank('会议通知'),meet=projectDocs.meetingNotice;
   d.body=meet.compose({...meet.defaults(),when:'2024年2月29日（星期三）13:00',venue:'会议室',attendees:'各部门'});
   const labels=(doc,m)=>documentCheck.review(doc,m).map(x=>x.label).join('|');
   const prior={no:'ＳＹＮＴＨＥＴＩＣ －００１',subject:'文件一'};
   documentCheck.record(prior);
   return [labels(d),labels({issuer:'紫境雅苑客户服务中心',body:'融泽府测试'}),
    labels({issuer:'紫境雅苑客户服务中心',body:'紫樾府测试'}),
    labels({},{no:'SYNTHETIC-001',subject:'文件二'}),labels({},{no:'SYNTHETIC-001',subject:'文件一'}),
    labels({},{no:'synthetic -001',subject:'文件二'}),labels({},{no:'SYNTHETIC-01',subject:'文件二'}),
    prior.no,JSON.parse(localStorage.getItem('bfwy.document.numbers.1'))[0][0]];
  });
  assert.match(checks[0],/星期不一致/);assert.match(checks[1],/不同项目/);
  assert(!checks[2]);assert.match(checks[3],/编号/);assert(!checks[4]);assert.match(checks[5],/编号/);assert(!checks[6]);
  assert.equal(checks[7],'ＳＹＮＴＨＥＴＩＣ －００１');assert.equal(checks[8],checks[7]);
  await p.fill('#docBody','融泽府测试');await p.fill('#docIssuer','紫境雅苑客户服务中心');await ready();
  await p.click('#review');await p.locator('#report .reviewLink').filter({hasText:'不同项目'}).click();
  assert.equal(await p.evaluate(()=>document.activeElement.id),'docIssuer');
  console.log('Version recovery, preflight alerts, focus routing, same-project alias and repeated numbers passed.');
  await choose('人员分工');
  await p.fill('#docTitle','11月26日｜示例工程组人员分工');
  await p.fill('#teamName0','甲');await p.fill('#team-plan0','核实设备记录');
  await p.click('#teamAdd');await p.fill('#teamName1','乙');await p.fill('#team-plan1','整理交接清单');
  await p.fill('#teamName1','甲');assert.match(await p.innerText('#teamStatus'),/同名/);await p.fill('#teamName1','乙');
  await p.locator('#teamParts .teamCard').last().getByRole('button',{name:'上移'}).click();
  assert.match((await data()).body,/^1\. 乙：整理交接清单/);
  await p.click('#teamToReport');await ready();
  assert.equal((await data()).title,'11月26日｜示例工程组工作日报');
  assert.equal(await p.inputValue('#team-plan1'),'核实设备记录');
  assert.equal(await p.inputValue('#team-done1'),'');
  await p.fill('#team-pending1','尚未实测，待核。');
  assert.match(await p.innerText('#teamStatus'),/待反馈 1 人/);
  await open(await data());assert.equal(await p.inputValue('#team-pending1'),'尚未实测，待核。');
  const dayGuard=await p.evaluate(()=>{
   const today=letterTools.today,ask=window.confirm,prompts=[];
   try{
    letterTools.today=()=>'2026-11-27';
    window.confirm=s=>{prompts.push(s);return prompts.length>1};
    const before=projectUI.get();
    $('teamToday').click();const cancelled=projectUI.get();
    $('teamToday').click();$('teamToday').click();
    return {prompts,before,cancelled,after:projectUI.get()};
   }finally{letterTools.today=today;window.confirm=ask}
  });
  assert.deepEqual(dayGuard.cancelled,dayGuard.before);
  assert.equal(dayGuard.prompts.length,2);assert.match(dayGuard.prompts[0],/保留.*证据/);
  assert.equal(dayGuard.after.title,'11月27日｜示例工程组工作日报');
  assert.equal(dayGuard.after.body,dayGuard.before.body);
  await shot('team');console.log('Assignment reorder and plan to work report with no assumed outcomes passed.');
  await choose('每周电梯安全排查报告');
  assert.equal(await p.inputValue('[data-sheet=evaluation]'),'');
  await p.fill('[data-sheet=project]','示例公司');await p.fill('[data-sheet=risks]','记录甲');await p.selectOption('[data-sheet=evaluation]','2');await ready();
  assert.equal(await p.locator('.paper .workTable tr').count(),6);assert.equal(await p.locator('.paper').count(),1);
  assert.match(await p.innerText('#sheets'),/☑ 存在安全/);
  await shot('weekly');await choose('每月安全调度会议纪要');
  await p.fill('[data-sheet=year]','2024');await p.fill('[data-sheet=month]','2');await p.fill('[data-sheet=decisions]','后续分工待核。');await ready();
  assert.equal(await p.locator('.paper .workTable tr').count(),5);assert.equal(await p.locator('.paper').count(),1);
  assert.match(await p.innerText('#sheets'),/6\.会议研究采取的措施：后续分工待核/);
  await shot('monthly');console.log('Elevator weekly and monthly form geometry and no default safety evaluation passed.');
  await choose('电梯月度维保安排表');
  await p.fill('[data-sheet=year]','2024');await p.fill('[data-sheet=month]','2');
  await p.fill('[data-sheet=area]','示例甲、示例乙');await p.fill('[data-sheet=days]','29、1、15');await p.fill('[data-sheet=workers]','甲、乙');
  await p.fill('[data-sheet=remark]','维保内容\n示例');await ready();
  assert.equal(await p.locator('.paper .liftBackdrop').count(),1);assert.equal(await p.locator('.paper .workTable tr').count(),4);
  assert.equal(await p.locator('.paper .workTable td[rowspan="3"]').count(),2);
  assert.match(await p.innerText('#sheets'),/2024年2月01日[\s\S]*2024年2月29日[\s\S]*第三次维保/);
  const testPlan=await data();
  testPlan.sheet.entries=Array.from({length:10},(_,i)=>({area:'示例'+i+'栋',days:'1、15',workers:'甲、乙'}));
  await open(testPlan);assert.equal(await p.locator('.paper').count(),1);
  await shot('schedule');
  testPlan.sheet.entries.push({area:'示例末栋',days:'22',workers:'丙'});await open(testPlan);
  assert.equal(await p.locator('.paper .liftBackdrop').count(),2);assert.match(await p.innerText('#sheets'),/续/);
  await p.fill('[data-sheet=days] >> nth=0','30');await ready();assert.match(await p.innerText('#wfNotes'),/日期无效/);
  console.log('Lift schedules: leap days, sorting, grouping, visit numbers and repeated page art passed.');
  assert.deepEqual(errors,[]);
 }catch(e){console.error('Failure in offline task flow',e);throw e}
 finally{await browser.close();await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
