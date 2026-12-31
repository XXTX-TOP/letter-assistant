// Browser checks use an isolated offline context. No user drafts or real photos.
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {execFileSync}=require('node:child_process');

(async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'letter-qa-'));
 const browser=await chromium.launch({channel:process.argv[3]||'msedge'});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1420,height:950}});
  const errors=[],prompts=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',async d=>{prompts.push(d.message());await d.accept()});
  await page.goto(pathToFileURL(process.argv[2]).href+'#editor');
  await page.evaluate(async()=>{await songReady;await document.fonts.ready});
  await page.evaluate(()=>{
   const body=$('body'),paper=()=>$('sheets').querySelector('.paper');
   function write(s){
    body.value=s;body.setSelectionRange(s.length,s.length);render('body');
    const el=paper().querySelector('[data-offset]');
    if(frameCursors.get(paper().parentNode)?.[0]!==el||el.dataset.offset!=='0')throw Error('first caret');
    if(s&&!s.includes('\n')&&el.textContent!==s)throw Error('first paragraph text changed');
   }
   function compare(value,reuse){
    const old=paper(),head=old.querySelector('.subject'),sign=old.querySelector('.sign');
    write(value);
    const current=paper(),live=current.outerHTML;
    const kept=current===old&&head&&current.querySelector('.subject')===head&&sign&&current.querySelector('.sign')===sign;
    if(!!kept!==reuse)throw Error('unexpected first-line reuse');
    write('不同的前段\n另一个段落');resetMetrics();write(value);
    if(live!==paper().outerHTML)throw Error('first line differs from complete pagination');
   }
   restore({...defaults(),subject:'首段试验',org:'测试部门',to:'示例接收人',date:'2026-12-27',body:'',sync:true,embed:false});render();
   compare('请核查电梯状态',true);compare('',true);
   compare('工具🔧 & <文字>',false);compare('',false);
   compare('第一段',true);
   $('subject').value='另一主题';compare('',false);
   if(!paper().querySelector('.subject').textContent.includes('另一主题'))throw Error('stale subject');
   // Changing a radio programmatically does not emit input. The next edit
   // must pick it up and invalidate a previously reusable page header.
   for(const level of ['紧急','加急','普通']){
    const radio=$('entry').querySelector('input[name="level"][value="'+level+'"]');
    radio.checked=true;
    $('body').value='合成'+level+'内容';render('body');
    const saved=validDraft(JSON.stringify(getDraft()));
    if(saved.level!==level||!paper().querySelector('.code').textContent.includes('☑'+level))throw Error('stale letter priority');
    restore(saved);render('body');
    if(!radio.checked||getDraft().level!==level)throw Error('lost letter priority on restore');
   }
   // Clearing a date cannot silently supply the current day, even after
   // saving the incomplete draft or switching the signature back to sync.
   const date=$('date'),sign=$('signDate'),sync=$('sync');
   date.value='';render('date');
   const blank=validDraft(JSON.stringify(getDraft()));
   restore(blank);render();
   if(date.value||sign.value||!date.validity.valueMissing||!date.classList.contains('dateEmpty')||
      !paper().querySelector('.code').textContent.includes('____.__.__')||
      !paper().querySelector('.sign').textContent.endsWith('____年__月__日')||
      $('numberYear').placeholder!=='____'||$('numberMonth').placeholder!=='__')throw Error('blank date became today');
   date.value='2026-12-27';sync.checked=false;render('sync');
   if(!sign.required||!sign.validity.valueMissing||!paper().querySelector('.sign').textContent.endsWith('____年__月__日'))
    throw Error('missing separate signature used issue date');
   sync.checked=true;render('sync');
   if(date.classList.contains('dateEmpty')||sign.value!==date.value||!paper().querySelector('.sign').textContent.endsWith('2026年12月27日'))
    throw Error('issue date was not restored');
  });
  await page.evaluate(async()=>{
   function check(ok,label){if(!ok)throw Error(label)}
   const manual=$('guideData').textContent;
   for(const topic of ['约谈记录表','员工考核','加急销户率','我的模板','只改选中内容'])
    check(manual.includes(topic),'missing offline guide topic '+topic);
   const data={subject:'关于进一步加强项目公共区域设施设备运行维护管理工作及开展现场检查的通知',
    date:'2026-12-13',signDate:'2025-09-10',sync:false,numberYear:'2024',numberMonth:'7',
    seq:'5',to:'示例单位',body:'一、情况\nA & B <示例>\n'+'核对标点、文字和图片。'.repeat(230)+'🌿\n末段内容。'};
   restore(data);
   for(const name of ['spring','november','august']){
    $('template').value=name;$('template').dispatchEvent(new Event('input',{bubbles:true}));
    render();const m=model();
    check(m.no==='BFWY/HN-2024-07-005'&&m.sign.slice(-1)[0]==='2025年9月10日','date');
    check($('sheets').querySelector('.subject').textContent==='主题：'+data.subject,'title');
    check($('sheets').querySelector('.pagenum.'+m.footerMode),'footer');
    const problems=reviewLayout(m);check(!problems.length,problems.join(','));
    for(const index of [0,1100,$('body').value.length]){
     $('body').setRangeText('新增',index,index);
     render('body');
     const snapshot=() => [...document.querySelectorAll('.paper')].map(p=>p.innerHTML).join('|');
     const cached=snapshot();restore(getDraft());
     check(snapshot()===cached,'incremental vs fresh render');
     for(const n of document.querySelectorAll('.paper [data-offset]')){
      check($('body').value.startsWith(n.textContent,+n.dataset.offset),'offset');
     }
    }
   }
   // Cursor shifts may change their decimal width. Text resembling an
   // offset, headings, rich runs, footer markup and attachments stay opaque.
   {
    const suffix='" class="para head"><span>第 99 条 &lt;div data-offset="999"&gt;</span></div>';
    const header='<div data-offset="',list=[header+'99'+suffix,header+'9999'+suffix,'<div class="sign">99</div>'];
    const positions=[];
    const partial=shiftedParts(list,1,99,positions);
    check(partial[0]===list[0]&&partial[1]===header+'10000'+suffix&&partial[2]===list[2]&&
     JSON.stringify(positions)==='[null,"10000"]','rebased positions disagree with markup');
    const next=shiftedParts(list,1);
    check(next[0]===header+'100'+suffix&&next[1]===header+'10000'+suffix&&next[2]===list[2],'offset digit transition');
    check(shiftedParts(next,-1).every((s,i)=>s===list[i])&&shiftedParts(list,0)===list,'offset move back');
   }
   // The startup batch must match independent measurement of every block,
   // not just another call through the same batch. Exercise both sides
   // of the previous 24-paragraph threshold and a multi-line signature.
   {
    const batched=measureParagraphs,measure=$('measure');
    for(const size of [0,1,8,23,24]){
     const draft={subject:'关于本次合成现场复核记录的补充说明'.repeat(3),to:'示例收文单位',
      body:Array.from({length:size},(_,i)=>i===1?'一、核对情况':'第'+i+'项。现场复查记录。'.repeat(3)).join('\n'),
      closing:'请予复核。',attachment:'记录一\n记录二',org:'合成发文单位'.repeat(4)};
     const changes=new MutationObserver(()=>{});
     changes.observe(measure,{childList:true});
     restore(draft);
     const written=changes.takeRecords().filter(r=>r.addedNodes.length).length;
     changes.disconnect();
     const markup=$('sheets').innerHTML,sizes=new Map(heights);
     check(!measure.firstChild,'retained cold measurements');
     if(size<24)check(written===1,'sequential cold writes '+size+' '+written);
     try{measureParagraphs=()=>{};restore(draft)}finally{measureParagraphs=batched}
     check(markup===$('sheets').innerHTML&&sizes.size===heights.size&&
      [...sizes].every(([key,h])=>h>0&&h===heights.get(key)),'independent cold geometry '+size);
    }
   }
   // A suffix update must produce exactly the same pages as a fresh, uncached layout.
   const long=Array.from({length:960},(_,i)=>i%97===0?'一、检查内容':i%51===0?'现场复核及跟进。'.repeat(55):
     i%5===0?'  相同段落🌿  \n':'第'+i+'项并请核实。').join('\n');
   const input=$('body'),sheets=$('sheets'),snapshot=()=>sheets.innerHTML;
   function edit(from,to,text){
    input.setRangeText(text,from,to,'end');render('body');
    check(!$('measure').firstChild,'preview retained text in the offscreen ruler');
   }
   function compare(label){
    const partial=snapshot();
    const count=Array.from(lines(input.value).join('').replace(/\s/g,'')).length+' 字';
    check($('count').textContent===count,label+' incremental word count');
    check(JSON.stringify(bodyPlan.lines)===JSON.stringify(lines(input.value)),label+' cached text mismatch');
    restore(getDraft());
    check(snapshot()===partial,label+' changed pages, offsets or footers');
    check(reviewLayout(model()).length===0,label+' review');
   }
   // No animation frame can run between the edit and beforeprint here.
   // A just-opened IME session must not replace the last committed value.
   restore({subject:'打印同步',body:'打印前的旧段落'});
   input.focus();
   input.value='实验室设备台';
   input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:input.value}));
   input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
   input.value+='zhang';
   input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,inputType:'insertCompositionText',data:'zhang'}));
   window.dispatchEvent(new Event('beforeprint'));
   try{
    check(sheets.textContent.includes('实验室设备台')&&!/打印前的旧段落|实验室设备台账|zhang/.test(sheets.textContent),'print committed editing frame');
    check(input.value==='实验室设备台zhang','print must not commit or erase marked input');
   }finally{
    window.dispatchEvent(new Event('afterprint'));
    input.value='实验室设备台';
    input.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}));
   }
   // A confirmed IME replacement can reach the print boundary before
   // either its input notification or the next event-loop turn.
   {
    const initial={subject:'关于资料核查的函',to:'示例单位',seq:'8',body:'请核实设备台帐记录。'};
    const begin=()=>{
     restore(initial);input.focus();input.setSelectionRange(6,7);
     input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
     input.setRangeText('zhang',6,7,'end');
     input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,inputType:'insertCompositionText',data:'zhang'}));
    };
    const end=()=>input.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'账'}));
    const settle=()=>input.setRangeText('账',6,11,'end');
    const echo=()=>input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertFromComposition',data:'账'}));
    const snapshotNow=expected=>{
     window.dispatchEvent(new Event('beforeprint'));
     try{
      check(sheets.textContent.includes(expected)&&!sheets.textContent.includes('zhang')&&getDraft().body===expected,'IME print snapshot '+expected);
     }finally{window.dispatchEvent(new Event('afterprint'))}
    };
    begin();const start=revision;settle();end();
    snapshotNow('请核实设备台账记录。');snapshotNow('请核实设备台账记录。');echo();
    await new Promise(resolve=>setTimeout(resolve,0));
    check(revision===start+1&&input.selectionStart===7,'print and final IME input must commit once');
    begin();end();snapshotNow(initial.body);
    check(input.value==='请核实设备台zhang记录。','late IME value must remain untouched');
    settle();echo();snapshotNow('请核实设备台账记录。');
    begin();settle();end();restore({...initial,body:'下一份合成稿。'});
    snapshotNow('下一份合成稿。');
    // The Mac PDF bridge consumes the checked layout without a beforeprint event.
    begin();settle();end();
    const host=window.webkit;
    let sent=false;
    try{
     window.webkit={messageHandlers:{printDoc:{postMessage(){sent=sheets.textContent.includes('请核实设备台账记录。')}}}};
     await $('printPdf').onclick();
     check(sent&&getDraft().body==='请核实设备台账记录。','PDF bridge must see the complete IME edit');
    }finally{
     filing.finishPDF(false);
     if(host===undefined)delete window.webkit;else window.webkit=host;
    }
   }
   // Selection controls and native status are live, but repeating their
   // existing values should not wake the observer for every key.
   restore({subject:'状态回归',body:'合成输入。'});
   input.focus();
   const type=c=>{
    input.setRangeText(c,2,3,'end');
    input.dispatchEvent(new Event('input',{bubbles:true}));
    previewSync.flush();
   };
   // A text-only edit has no formatting history to shift. Measure actual
   // reads separately from the following input event and cursor repaint.
   const getters={value:0,selectionStart:0,selectionEnd:0};
   try{
    for(const key of Object.keys(getters)){
     const descriptor=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,key);
     Object.defineProperty(input,key,{...descriptor,get(){getters[key]++;return descriptor.get.call(this)}});
    }
    input.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,inputType:'insertText',data:'甲'}));
    check(Object.values(getters).every(n=>n===0),'read old plain-text state for an unused formatting delta');
   }finally{for(const key of Object.keys(getters))delete input[key]}
   type('甲');
   const watch=new MutationObserver(()=>{});
   watch.observe($('formatBar'),{subtree:true,attributes:true,attributeFilter:['aria-pressed']});
   watch.observe($('state'),{childList:true});
   watch.observe($('flash'),{attributes:true,attributeFilter:['hidden']});
   watch.observe($('report'),{attributes:true,attributeFilter:['hidden']});
   type('乙');type('丙');
   check(watch.takeRecords().length===0,'redundant status or formatting changes');
   watch.disconnect();
   check($('state').textContent==='正在暂存…'&&sheets.textContent.includes('合成丙入。'),'stale text/status');
   clearTimeout(storeTimer);
   input.blur();
   // Preserve the precise selection at a mark boundary, even across a
   // repeated character. Farther on, do not ask WebKit to walk the long
   // textarea twice. A replacement can differ from the announced range.
   {
    const repeated='甲甲甲甲甲甲𠮷甲甲';
    const runs=[[0,2,1,'FF0000']];
    const verifyRange=(start,end,value,reads,from=start,to=end)=>{
     restore({subject:'合成选区',body:repeated,marks:{body:runs}});
     input.focus();input.setSelectionRange(start,end);
     let actual=0;
     const descriptor=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'selectionEnd');
     try{
      Object.defineProperty(input,'selectionEnd',{...descriptor,get(){actual++;return descriptor.get.call(this)}});
      input.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,inputType:'insertText',data:value}));
     }finally{delete input.selectionEnd}
     check(actual===reads,'unneeded or missing selection end at '+start);
     input.setRangeText(value,from,to,'end');
     input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:value}));
     previewSync.flush();
     const text=repeated.slice(0,from)+value+repeated.slice(to);
     const expected=textMarks.edit(runs,repeated,text,null,[start,end]);
     const draft=getDraft();
     check(draft.body===text&&JSON.stringify(draft.marks?.body||[])===JSON.stringify(expected),
      'mark drift at '+start+'..'+end);
     check(input.selectionEnd===from+value.length,'caret moved after edit at '+start);
     input.blur();clearTimeout(storeTimer);
    };
    verifyRange(0,0,'甲',1);
    verifyRange(2,2,'甲',1);
    verifyRange(3,4,'乙',1);
    verifyRange(4,5,'甲甲',0);
    verifyRange(6,8,'🌿',0);
    verifyRange(8,10,'',0);
    verifyRange(10,10,'乙',0,0,1);
   }
   // The host optimization may operate only when loading an inactive
   // multiline body. Retain native listeners, field association and focus.
   {
    const savedHost=window.webkit,holder=input.parentNode,next=input.nextSibling;
    const text='合成草稿含𠮷和 ABC。\n'.repeat(350)+'最后一段。';
    const monitor=new MutationObserver(()=>{});
    const watch=el=>monitor.observe(el.parentNode,{childList:true});
    const moved=el=>monitor.takeRecords().some(m=>[...m.removedNodes].includes(el));
    let seen=0;
    const listened=()=>seen++;
    input.addEventListener('input',listened);
    try{
     window.webkit={messageHandlers:{letterDesktop:{}}};
     $('subject').focus();
     watch(input);
     restore({subject:'合成长文',body:text});
     check(moved(input)&&input===$('body')&&holder===input.parentNode&&next===input.nextSibling,'restore replaced or misplaced the control');
     check(input.form===$('entry')&&document.activeElement===$('subject')&&getDraft().body===text&&!seen,'restore focus, form, or content');
     input.focus();input.setSelectionRange(2,4);
     restoreBodyValue(input,text);
     check(!moved(input)&&input.selectionStart===2&&input.selectionEnd===4,'active field detached');
     type('后');
     check(seen===1&&!moved(input)&&sheets.textContent.includes('合成后稿'),'existing listeners after restore');
     clearTimeout(storeTimer);input.blur();
     restoreBodyValue(input,'短文。');
     check(!moved(input),'short field detached');
     const doc=$('docBody'),parent=doc.parentNode;
     watch(doc);restoreBodyValue(doc,text);
     check(moved(doc)&&doc===$('docBody')&&doc.parentNode===parent&&doc.value===text,'document control lost');
     restoreBodyValue(doc,'');
     window.webkit=undefined;
     restoreBodyValue(input,text);
     check(!moved(input),'non-Mac field detached');
    }finally{
     monitor.disconnect();input.removeEventListener('input',listened);
     if(savedHost)window.webkit=savedHost;else delete window.webkit;
    }
   }
   // Use actual visual lines and compare with a completely fresh plan.
   {
    const draft={subject:'合成行级复核',body:'甲'.repeat(240)};
    restore(draft);await document.fonts.ready;restore(draft);
    const plan=bodyPlan,node=sheets.querySelector('.para[data-offset="0"]').firstChild;
    const proof=verifyLineEdit;
    let hits=0;
    try{
     verifyLineEdit=(...args)=>{const ok=proof(...args);if(ok)hits++;return ok};
     edit(145,146,'乙');edit(146,147,'丙');
    }finally{verifyLineEdit=proof}
    check(hits===2&&bodyPlan===plan&&node.isConnected&&node.data===input.value,'line proof or node lost');
    compare('adjacent visual line edits');
    edit(145,147,'🙂');compare('scalar fallback');
   }
   // A short, unmarked line can be updated in isolation only after measuring
   // it. Cache hits must refresh the recency of the exact formatted line.
   const plain=Array.from({length:156},(_,i)=>i===96?'i'.repeat(70):'第'+i+'项现场复核。').join('\n');
   restore({subject:'合成文稿',body:plain});
   await document.fonts.ready;
   const at=plain.indexOf('第83项')+4,oldNode=sheets.querySelector('[data-offset="'+(at-4)+'"]').firstChild;
   const originalHTML=textMarks.html;
   let calls=0;
   try{
    textMarks.html=(...args)=>{calls++;return originalHTML(...args)};
    edit(at,at+1,'甲');
   }finally{textMarks.html=originalHTML}
   check(calls===1&&oldNode.isConnected&&oldNode.data[4]==='甲','one isolated paragraph expected');
   // A second edit to the same fully visible block needs no post-write
   // caret range. Scrolling it off screen must bring back exact tracking.
   const deskView=$('desk'),visible=oldNode.parentElement;
   deskView.scrollTop+=visible.getBoundingClientRect().top-deskView.getBoundingClientRect().top-90;
   check(!needsCaretFollow(visible),'expected the whole paragraph inside the viewport');
   let caretReads=0;
   const rect=Range.prototype.getBoundingClientRect;
   try{
    Range.prototype.getBoundingClientRect=function(){caretReads++;return rect.call(this)};
    // A cache miss supplies fresh geometry. Clearing the ruler before
    // checking visibility would invalidate it and force a second layout.
    const readBounds=deskView.getBoundingClientRect;
    let readWhileMeasured=false;
    try{
     deskView.getBoundingClientRect=function(){
      if($('measure').firstChild)readWhileMeasured=true;
      return readBounds.call(this);
     };
     edit(at,at+1,'核');
    }finally{delete deskView.getBoundingClientRect}
    check(readWhileMeasured,'stale geometry between paragraph measurement and viewport read');
    edit(at,at+1,'现');
    check(!caretReads,'forced caret layout for visible line');
    deskView.scrollTop=0;
    check(needsCaretFollow(visible),'offscreen line needs scrolling');
    edit(at,at+1,'甲');
    check(caretReads===1&&deskView.scrollTop>0,'failed to restore caret tracking');
   }finally{Range.prototype.getBoundingClientRect=rect}
   for(let i=0;i<15;i++)edit(at,at+1,String.fromCharCode(0x5400+i));
   const [hot,cold]=bodyPlan.recent.keys();
   edit(at,at+1,'甲');
   check([...bodyPlan.recent.keys()].at(-1)===hot,'cached height hit not refreshed');
   edit(at,at+1,'乙');
   check(bodyPlan.recent.size===16&&bodyPlan.recent.has(hot)&&!bodyPlan.recent.has(cold),'evicted a recently reused line');
   compare('plain correction and cache reuse');
   // Unequal-length edits can reuse a short line only if the entire raw
   // suffix matches. Every later paragraph and checkpoint must still use
   // the current absolute UTF-16 offsets, including rows on the same page.
   {
    const draft={subject:'正文前部改字',body:plain};
    restore(draft);
    const original=bodyPlan,points=JSON.stringify(original.points),markup=snapshot();
    const before=Array.from(sheets.querySelectorAll('[data-offset]'));
    const offsets=before.map(n=>+n.dataset.offset);
    for(const row of [0,31,32,33,82,154]){
     const pos=offsets[row]+3,old=before[row].firstChild;
     const previous=Element.prototype.getAttribute;
     let offsetReads=0;
     try{
      Element.prototype.getAttribute=function(name){
       if(name==='data-offset')offsetReads++;
       return previous.call(this,name);
      };
      edit(pos,pos,'甲乙');
     }finally{Element.prototype.getAttribute=previous}
     check(offsetReads===0,'read back all following offsets '+row);
     check(bodyPlan===original&&old.isConnected&&old.data.includes('甲乙'),'rebuilt interior line '+row);
     check(before.every((el,i)=>el.isConnected&&+el.dataset.offset===offsets[i]+(i>row?2:0)&&
      input.value.startsWith(el.textContent,+el.dataset.offset)),'shifted cursor '+row);
     check(original.points.every(p=>input.value.startsWith(original.lines[p.index],p.offset)&&
      input.value.indexOf(original.lines[p.index],p.searchAt)===p.offset),'shifted checkpoint '+row);
     edit(pos,pos+2,'');
     check(bodyPlan===original&&input.value===plain&&markup===snapshot()&&
      JSON.stringify(original.points)===points,'failed to undo interior edit '+row);
    }
    const near=offsets[31]+3;
    edit(near,near,'加');
    edit(offsets[32]+4,offsets[32]+4,'急');
    edit(input.value.length,input.value.length,'末');
    compare('successive shifts across an existing checkpoint');
    restore(draft);
    const old=bodyPlan;
    input.setRangeText('改',offsets[110]+1,offsets[110]+2,'end');
    edit(near,near,'加');
    check(bodyPlan!==old,'accepted an unrelated later edit');
    compare('single caret with two separate edits');
    restore(draft);
    edit(near,near,'\n');
    compare('interior newline changes the paragraph count');
    restore(draft);
    edit(near,near,'字'.repeat(130));
    compare('interior line changes height');
    restore(draft);
    edit(near,near,'𠮷');
    compare('UTF-16 offsets and character count after a supplementary character');
   }
   // A short final line has a checkpoint but no following checkpoint.
   // Its signature may stay in place only while its measured height agrees.
   restore({subject:'合成文稿',body:plain});
   const last=plain.length,lastNode=Array.from(sheets.querySelectorAll('.para[data-offset]')).at(-1).firstChild;
   const tailPlan=bodyPlan;
   edit(last-1,last,'甲');
   check(bodyPlan===tailPlan&&lastNode.isConnected&&lastNode.data.endsWith('甲'),'terminal correction lost the original line');
   edit(last,last,'乙');
   check(bodyPlan===tailPlan&&lastNode.data.endsWith('甲乙')&&$('count').textContent===tailPlan.characters+' 字','terminal insertion');
   edit(last-1,last+1,'。');
   check(bodyPlan===tailPlan&&input.value===plain&&lastNode.data.endsWith('。'),'terminal undo');
   compare('terminal correction, insertion and undo');
   edit(last,last,'\n另起一段。');compare('new paragraph after a terminal edit');
   restore({subject:'合成文稿',body:plain});
   const narrow=plain.indexOf('i'.repeat(70));
   edit(narrow,narrow+70,'宽'.repeat(70));compare('same UTF-16 length with a different measured height');
   input.setRangeText('查',at+20,at+21);
   edit(at,at+1,'核');compare('two paragraphs changed before render');
   edit(at,at+2,'🌿');compare('same UTF-16 length with a new scalar count');
   edit(at-4,at-3,' ');compare('new leading whitespace');
   edit(at-5,at-4,'合');compare('replaced newline');
   restore({subject:'合成文稿',body:plain});
   formatUI.load({...getDraft(),marks:{body:[[at,at+1,1,'']]}},false);
   edit(at,at+1,'甲');
   check(sheets.querySelector('.para .markedBold')?.textContent==='甲','new style was ignored');
   compare('marked correction');
   // A distant highlight must not require a full array of paragraph marks
   // on every repaint. Export still consumes this array with the original
   // UTF-16 offsets, even when preview rejoined a shifted suffix.
   {
    const first=[0,3,1,'FF0000'],marks={body:[first],subject:[[0,2,1,'']]};
    const original=textMarks.letter;
    let projected=0;
    try{
     textMarks.letter=(...args)=>{
      const mapped=original(...args);projected+=mapped.body.length;return mapped;
     };
     restore({subject:'合成文稿',body:plain,marks});
     const plan=bodyPlan,tail=sheets.querySelectorAll('[data-offset]');
     edit(plain.length,plain.length,'甲');
     check(bodyPlan===plan&&tail[tail.length-1].textContent.endsWith('甲'),'plain tail after earlier highlight rebuilt');
     const index=plain.indexOf('第9项')+3;
     edit(index,index,'乙');
     check(bodyPlan.reusedFrom>0&&projected===0,'unnecessary full style projection or no convergence');
     check(sheets.querySelector('.para .markedBold')?.textContent===plain.slice(0,3),'preceding mark changed');
     const full=model();
     check(projected===full.body.length&&JSON.stringify(full.rich.body[0])===JSON.stringify([first])&&
      full.rich.body.slice(1).every(row=>!row.length),'Word mark projection lost');
    }finally{textMarks.letter=original}
    compare('insert after body mark and before terminal paragraph');
    // A second field may keep the same absolute ranges across a replacement.
    // The text under the later range has moved. Do not just move the old DOM.
    const fixed={body:[[at,at+1,1,'FF0000']]};
    restore({subject:'合成文稿',body:plain,marks:fixed});
    input.setRangeText('乙',2,2,'end');
    formatUI.load({...getDraft(),marks:fixed},false);
    render('body');
    check(sheets.querySelector('.para .markedBold')?.textContent===input.value[at],'reused a shifted highlight');
    compare('reflow across an unchanged absolute mark');
    edit(1,1,'丙');
    check(getDraft().marks.body[0][0]===at+1,'mark lost before edited paragraph');
    compare('reflow when a later mark actually moves');
   }
   restore({subject:'合成文稿',body:plain});
   $('closing').value='特此函告。';$('attachment').value='复核清单';
   edit(at,at+1,'乙');compare('changed closing and attachments');
   restore({subject:'合成文稿',body:plain,blocks:[{kind:'point',trade:'示例',drawing:'',place:'',problem:'问题',advice:'请复核',pics:[]}]});
   blocks[0].problem='更新后的问题';
   edit(at,at+1,'丙');compare('changed issue table');
   // Changes to the closing, a photograph, caption or issue can land in the
   // same frame as body typing. The incremental path must see all of them.
   const pictures=Array.from({length:4},(_,i)=>({kind:'photo',caption:'合成图'+i,
    pics:[{url:logo,w:247,h:71}]}));
   for(const n of [1,6,30,128,156]){
    const body=plain.split('\n').slice(0,n).join('\n');
    restore({subject:'图文回归',body,blocks:pictures,closing:'特此函告。',attachment:'核对附件'});
    const initial=bodyPlan,photo=sheets.querySelector('.picblock img');
    const start=body.indexOf('现场');
    const first=sheets.querySelector('[data-offset]').firstChild;
    edit(start,start+1,'甲');
    check(bodyPlan===initial&&first.isConnected&&first.data.includes('甲场')&&photo.isConnected,'first edit '+n);
    edit(body.length,body.length,'乙');
    check(bodyPlan===initial&&photo.isConnected,'terminal edit '+n);
    compare('short or photo fast path '+n);
    pictures[0].caption+='新';
    edit(start,start+1,'丙');
    check(sheets.querySelector('.caption').textContent===pictures[0].caption,'changed caption');
    compare('caption in same frame '+n);
    pictures[0].pics[0].w+=2;
    edit(start,start+1,'丁');compare('resized picture '+n);
   }
   const beforeURL=pictures[0].pics[0].url;
   pictures[0].pics[0].url=beforeURL.slice(0,beforeURL.indexOf(',')+1)+btoa(atob(beforeURL.split(',')[1])+'test');
   edit(1,2,'乙');compare('replaced image in same frame');
   check(photoURLs.get(pictures[0].pics[0]).url!==beforeURL,'stale original after replacement');
   input.setSelectionRange(1,1);
   edit(1,1,'新');compare('changed length with pictures');
   check(sheets.querySelectorAll('.picblock').length===4,'duplicated photo suffix');
   restore({subject:'结语回归',body:'现场复检。\n特此函告。',closing:'特此函告。'});
   edit(input.value.length-1,input.value.length,'！');
   check(sheets.querySelector('[data-source="closing"]'),'missing restored closing');
   compare('restore closing');
   edit(input.value.length-1,input.value.length,'。');
   check(!sheets.querySelector('[data-source="closing"]'),'duplicate closing');
   compare('deduplicate closing');
   restore({...data,body:long,closing:'特此函告。'});
   const lastPage=bodyPlan.pp.at(-1),change=input.value.indexOf('检查内容');
   edit(change,change+2,'查验');
   check(bodyPlan.reusedFrom>0&&bodyPlan.pp.at(-1)===lastPage,'same-width edit repaginated end');
   edit(change+2,change+4,'范围');compare('rejoin first page');
   const suffix=Array.from(sheets.querySelectorAll('.paper [data-offset]')).at(-1),initialOffset=+suffix.dataset.offset;
   edit(change,change,'增');
   check(bodyPlan.reusedFrom>0&&suffix.isConnected&&+suffix.dataset.offset===initialOffset+1,'insert invalidated suffix');
   edit(change,change+1,'');
   check(suffix.isConnected&&+suffix.dataset.offset===initialOffset,'delete invalidated suffix');
   compare('length-changing insertion and deletion');
   const first=sheets.querySelector('.paper'),total=sheets.childElementCount;
   const base=bodyPlan.base;
   const observed=new MutationObserver(()=>{});
   observed.observe($('measure'),{childList:true});
   for(let i=0;i<8;i++)edit(input.value.length-1,input.value.length,i%2?'乙':'甲');
   const measured=observed.takeRecords().flatMap(r=>[...r.addedNodes]).filter(n=>n.nodeType===1&&n.hasAttribute('data-offset'));
   observed.disconnect();
   check(measured.length===2,'undo/redo should measure only two distinct new paragraphs, got '+measured.length);
   for(let i=0;i<20;i++)edit(input.value.length-1,input.value.length,String.fromCharCode(0x5000+i));
   check(bodyPlan.recent.size===16&&[...bodyPlan.recent.keys()].every(k=>k.length<=768),'unbounded local measurements');
   check(bodyPlan.base===base&&heights.size<100,'tail triggered full reflow');
   check(bodyPlan.points.at(-1).index===bodyPlan.lines.length-1&&heights.size<=2,'tail recalculated earlier paragraphs');
   check(first===sheets.querySelector('.paper'),'lost first page');
   check($('desk').scrollTop>1000,'follow last');
   input.setSelectionRange(0,0);followInput('body');check($('desk').scrollTop<1000,'follow first');
   compare('tail');
   const tailEnd=input.value.length,tailPages=sheets.childElementCount;
   edit(tailEnd,tailEnd,'本段跨页，继续复核🌿。'.repeat(210));
   check(sheets.childElementCount>tailPages,'last paragraph did not cross a page');
   compare('multi-page last paragraph');
   edit(tailEnd,input.value.length,'');
   check(sheets.childElementCount===tailPages,'stale pages after shortening last paragraph');
   compare('shorten last paragraph');
   for(let i=0;i<3;i++)edit(input.value.length,input.value.length,'\n  追加🌿。  ');
   check(bodyPlan.points.slice(0,-1).every((p,i)=>p.index===(i+1)*32),'retained old last-paragraph checkpoints');
   edit(tailEnd,input.value.length,'');
   compare('append and remove across a checkpoint');
   edit(input.value.length,input.value.length,'\n附加一段。'.repeat(72));
   check(sheets.childElementCount>total,'expected new pages');
   edit(long.length,long.length+2,'\n前缀变化\n');compare('growth');
   edit(bodyPlan.points[12].offset,bodyPlan.points[12].offset,'\n 🌱  \n');
   edit(input.value.indexOf('第562项'),input.value.indexOf('第562项')+3,'复核');
   compare('whitespace, repeated lines and mixed edits');
   edit(bodyPlan.points[8].offset,input.value.length,'');compare('truncate at checkpoint');
   edit(input.value.length,input.value.length,'\n  末段 🏁📌\n 　 \n　补充事项。');compare('append astral characters and blank lines');
   edit(bodyPlan.points.at(-1).searchAt,input.value.length,'\n \n');compare('remove final paragraphs');
   $('subject').value='修改主题';$('footerMode').value='high';
   edit(input.value.length,input.value.length,'新段');compare('header and page geometry');
   edit(0,0,'　\n头一段\n');compare('first page');
   edit(input.value.length,input.value.length,'复查末段');
   check(bodyPlan.recent?.size,'expected a recent measurement before changing font');
   const previousMetrics=bodyPlan.base;
   formatUI.load({...getDraft(),typography:{body:'fang'}},false);
   edit(input.value.length,input.value.length,'字体切换');
   check(bodyPlan.base!==previousMetrics&&!bodyPlan.recent,'font change retained old measurements');
   compare('changed body font');
   const unbroken='管线🌿复查，跟进。'.repeat(3100);
   restore({...data,body:unbroken});
   check(!bodyPlan,'new document retained long letter checkpoints');
   let position=0;
   for(const fragment of sheets.querySelectorAll('.paper [data-offset]')){
    check(+fragment.dataset.offset===position,'position in unbroken paragraph');
    check(!/^[\udc00-\udfff]|[\ud800-\udbff]$/.test(fragment.textContent),'split emoji');
    check(unbroken.startsWith(fragment.textContent,position),'changed text');position+=fragment.textContent.length;
   }
   check(position===unbroken.length,'lost unbroken paragraph');
   check(northLayout.positions('🌿'.repeat(33000)).at(-1)===66000,'32-bit positions');
   resetMetrics();check(!bodyPlan&&!heights.size,'did not release cached measurements');
   restore({...data,to:''});check(!bodyPlan,'split middle paragraph retained short-letter state');
   $('export').click();check(!bodyPlan,'stale plan');
   check($('flash').textContent.includes('收文单位'),'required field');
   restore({...data,body:'第一段\n复检正文和字库。',subject:'测试 & 复检'});
   revision++;remember();const small=localStorage.getItem(KEY);
   const jpeg='data:image/jpeg;base64,'+btoa(atob(logo.split(',')[1])+'x'.repeat(3300000));
   const row={kind:'photo',caption:'大图',trade:'',drawing:'',place:'',advice:'',problem:'',
    pics:[{url:jpeg,w:247,h:71},{url:jpeg,w:247,h:71}]};
   blocks=[row];showBlocks();render();revision++;remember();
   check(photoURLs.size===2&&document.querySelector('.pics img').src.startsWith('blob:'),'thumbnail');
   check(photoSources.size===1&&photoURLs.get(row.pics[0])===photoURLs.get(row.pics[1]),'same source decoded twice');
   await photoDrafts.flush();
   check(localStorage.getItem(KEY)===small&&$('state').textContent.includes('带图草稿已存本机')&&photoDrafts.active('工作联系函'),'quota recovery');
   check(validDraft(JSON.stringify(getDraft())).blocks[0].pics[1].url===jpeg,'photo loss');
  });
  async function save(button,file){
   const download=page.waitForEvent('download',{timeout:15000});
   await page.click(button);
   await (await download).saveAs(path.join(tmp,file));
  }
  await save('#save','photo.json');
  await page.evaluate(async()=>{
   const canvas=document.createElement('canvas');canvas.width=2450;canvas.height=920;
   const photo={url:canvas.toDataURL('image/png'),w:canvas.width,h:canvas.height};
   const duplicate={...photo};
   restore({...getDraft(),blocks:[{kind:'photo',caption:'图',pics:[duplicate,photo]}]});
   const initial=photoURLs.get(duplicate);
   if(initial.refs!==2||photoSources.size!==1)throw Error('duplicate backing store');
   restore({...getDraft(),blocks:[{kind:'photo',caption:'图',pics:[photo]}]});
   if(initial!==photoURLs.get(photo)||initial.refs!==1)throw Error('surviving source revoked');
   await thumbnails;
   const entry=photoURLs.get(photo),img=document.querySelector('.pics img');
   if(!entry.small||img.src!==entry.small)throw Error('missing screen thumbnail');
   await img.decode();if(img.naturalWidth!==1152)throw Error('thumbnail bound');
   printPhotos(true);await img.decode();
   if(img.naturalWidth!==2450||img.src!==entry.original)throw Error('print used reduced photo');
   printPhotos(false);
   if(img.src!==entry.small)throw Error('thumbnail not restored');
  });
  await page.evaluate(()=>{restore({});if(photoURLs.size||photoSources.size)throw Error('photo cache leaked')});
  await page.evaluate(async()=>{
   // Hold native replies to exercise release, reopening and replacement in flight.
   const canvas=document.createElement('canvas');canvas.width=2200;canvas.height=100;
   const ctx=canvas.getContext('2d');
   const make=color=>{
    ctx.fillStyle=color;ctx.fillRect(0,0,canvas.width,canvas.height);
    return {url:canvas.toDataURL('image/jpeg'),w:canvas.width,h:canvas.height};
   };
   const pending=[],tick=()=>new Promise(done=>setTimeout(done,0));
   const previous=window.webkit;
   window.webkit={messageHandlers:{photoThumbnail:{postMessage:({content,compact})=>new Promise((done,fail)=>{
    pending.push({compact,finish:()=>done({content,backend:'fixture'}),fail});
   })}}};
   try{
    const a=make('red'),b=make('green'),c=make('blue'),large={...make('black'),w:5000,h:4000};
    photoURL(a);await tick();
    const source=photoURLs.get(a).source;
    releasePhotos();
    const again={...a};photoURL(again);
    if(pending.length!==1||photoURLs.get(again).source!==source)throw Error('reopened source decoded twice');
    photoURL(b);photoURL(c);photoURL(large);await tick();
    if(pending.length!==2||pending.some(x=>!x.compact))throw Error('expected two compact jobs');
    const old=photoURLs.get(b);
    b.url=c.url;photoURL(b);
    pending[1].finish();await tick();
    if(pending.length!==3||old.small||photoURLs.get(b).small)throw Error('late reply changed replacement');
    pending[0].finish();await tick();
    if(pending.length!==3||!photoURLs.get(again).small)throw Error('large photo overlapped an active decode');
    pending[2].finish();await tick();
    if(pending.length!==4||pending[3].compact||photoURLs.get(b)!==photoURLs.get(c))throw Error('exclusive job or reuse');
    pending[3].fail(Error('no native decoder'));await thumbnails;
    if(photoURLs.get(large).backend!=='bitmap'||thumbnailJobs.size)throw Error('serial bitmap recovery');
   }finally{
    if(previous)window.webkit=previous;else delete window.webkit;
    releasePhotos();
   }
   if(photoURLs.size||photoSources.size||thumbnailJobs.size)throw Error('retained sources');
  });
  await page.setInputFiles('#load',path.join(tmp,'photo.json'));
  await page.waitForFunction(()=>document.querySelectorAll('.pics img').length===2);
  await page.evaluate(()=>{
   if(blocks[0].pics.some(pic=>pic.url.length<4400000))throw Error('incomplete');
   document.querySelector('.remove').click();
  });
  await page.waitForFunction(()=>!photoURLs.size&&$('state').textContent==='草稿已存本机');
  await page.reload();await page.waitForSelector('.paper');
  assert.equal(await page.inputValue('#subject'),'测试 & 复检');
  await page.click('#review');
  await page.waitForFunction(()=>$('report').textContent.includes('检查通过'));
  await save('#export','first.docx');await save('#export','repeat.docx');
  assert.equal(prompts.filter(s=>s.includes('Letter Song')).length,1);
  execFileSync('python3',['tests/check.py',path.join(tmp,'first.docx'),path.join(tmp,'repeat.docx')]);
  execFileSync('python3',['-c',`from zipfile import ZipFile
with ZipFile('first.docx') as a, ZipFile('repeat.docx') as b:
 assert a.namelist()==b.namelist() and all(a.read(n)==b.read(n) for n in a.namelist())`],{cwd:tmp});
  assert.deepEqual(errors,[]);
  console.log('Templates, cursor, pagination, draft quota, photos, reload, fonts and repeated exports OK');
 }finally{
  await browser.close();await fs.rm(tmp,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1});
