'use strict';
// Loaded only by the pinned runtime's test entry. No test flags, debug port,
// renderer bridge or automation code is shipped in the package.
require('../hosted-only.cjs');
const {app,session,dialog,Menu}=require('electron');
const userDownloads=app.getPath('downloads'); // before private Chromium staging is configured
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const previewInput=require('../preview-input.cjs');
const root='/opt/letter-assistant-preview/resources/app';
const stage=process.argv.at(-1),out=path.join(process.env.RUNNER_TEMP,'linux-evidence');
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const dataDir=process.env.LETTER_LINUX_TAG?'/usr/share/doc':'/usr/share';
const meta=JSON.parse(fs.readFileSync(path.join(dataDir,'letter-assistant-preview/build.json'),'utf8'));
assert.ok(['write','restore'].includes(stage));
const loong=process.arch==='loong64'||process.arch==='loongarch64';
const cpu=loong?require('node:child_process').execFileSync('dpkg',['--print-architecture'],{encoding:'utf8'}).trim()
 :({x64:'amd64',arm64:'arm64'})[process.arch];
if(loong)assert.ok(['loongarch64','loong64'].includes(cpu));
assert.equal(meta.arch,cpu);
if(process.env.LETTER_LINUX_TAG){
 const locked=require('./rootfs/sources.json');
 assert.equal(process.env.LETTER_LINUX_TAG,locked.tag);
 assert.equal(meta.commit,locked.commit);
 assert.equal(meta.version,locked.version);
}else assert.equal(meta.commit,process.env.GITHUB_SHA);
assert.equal(meta.editor,digest(root+'/index.html'));
assert.equal(process.versions.electron,meta.runtime);
assert.equal(digest(process.execPath),digest('/opt/letter-assistant-preview/electron'));
fs.mkdirSync(out,{recursive:true});
const bailout=error=>{console.error(error);app.exit(1)};
setTimeout(()=>bailout('Timed out at '+stage),loong?510000:65000).unref();
async function testPage(stage){
 await songReady;await document.fonts.ready;
 const check=(ok,reason)=>{if(!ok)throw new Error(reason)};
 check(!globalThis.require&&!globalThis.process&&isSecureContext,'renderer isolation');
 check(!!document.querySelector('.paper')&&typeof window.letterFinishWrites==='function','editor failed to start');
 const text='本文件仅供离线测试。\n一、安排\n明日检查设备。';
 function photos(i){
  const c=document.createElement('canvas');c.width=180;c.height=120;
  const ctx=c.getContext('2d');ctx.fillStyle='rgb('+i*42+',40,120)';ctx.fillRect(0,0,c.width,c.height);
  return {url:c.toDataURL('image/png'),w:c.width,h:c.height};
 }
 const groups=[1,2,3,4].map(n=>({kind:'photo',trade:'',drawing:'',place:'',problem:'',advice:'',
  caption:'图注'+n,pics:[photos(n)]}));
 if(stage==='write'){
  const next=validDraft({...getDraft(),subject:'离线测试函',org:'合成单位',to:'合成收文单位',seq:'123',
    embed:false,body:text,blocks:groups});
  restore(next);
  $('body').dispatchEvent(new Event('input',{bubbles:true}));
  remember();
  await photoDrafts.flush();
 }else{
  for(let i=0;i<100&&$('subject').value!=='离线测试函';i++)await new Promise(r=>setTimeout(r,40));
 }
 const draft=getDraft();
 check(draft.subject==='离线测试函'&&draft.body===text,'draft content');
 check(draft.blocks.length===4&&draft.blocks.every((b,i)=>b.caption===groups[i].caption&&
  b.pics[0].url===groups[i].pics[0].url),'four pictures and captions');
 const word=await docx(model(),'fallback');
 const pkg=await wordArchive.open(new File([word],'合成测试.docx',{type:word.type}));
 check(pkg.paths.filter(p=>p.startsWith('word/media/')).length===4,'missing photos in docx');
 const content=pkg.doc.documentElement.textContent;
 check(content.includes('离线测试函')&&groups.every(g=>content.includes(g.caption)),'docx reopen');
 const answer=await window.letterFinishWrites();
 check(!answer,answer);
 const link=document.createElement('a'),u=URL.createObjectURL(word);
 link.download='合成测试.docx';link.href=u;document.body.append(link);link.click();
 const report={stage,pages:document.querySelectorAll('.paper').length,pictures:groups.length,
  wordBytes:word.size,draftBody:draft.body,worker:exportThread.running};
 return report;
}
async function testDispatch(){
 const d={...projectDocs.blank('印发通知'),issuer:'示例办公室',dept:'示例管理处',title:'巡查工作规定',
  date:'2026-02-06',to:'各站',body:'请认真执行。',dispatch:{prefix:'示办发',year:'2025',serial:'0041',note:true}};
 if(!projectUI.openDraft(d,true))throw Error('dispatch form');
 if($('governmentExport').hidden||!$('govPanel').hidden||!$('sealNotice').hidden)throw Error('OFD pane visibility');
 $('governmentExport').open=true;
 if(!$('govOFD').getClientRects().length)throw Error('unreachable OFD button');
 $('governmentExport').open=false;
 const m=projectUI.check();
 if(!m)throw Error($('report').textContent);
 const code='示办发〔2025〕41号';
 const signed='示例办公室　　示例管理处';
 const expected=[signed,'关于印发《巡查工作规定》的通知',code,'各站：','请认真执行。',signed+'2026年2月6日','（此件公开发布）'];
 const rendered=()=>[...$('sheets').querySelectorAll('.docP')].map(p=>p.textContent.replace(/\n/g,''));
 if(JSON.stringify(rendered())!==JSON.stringify(expected))throw Error('dispatch public order '+JSON.stringify(rendered()));
 const word=await docx(m,'fallback');
 const pkg=await wordArchive.open(new File([word],'通知.docx',{type:word.type}));
 // The title and signature each occupy one Word paragraph with an
 // explicit line break. DOM textContent alone drops both breaks.
 const source=wordSource.describe(pkg),paragraphs=source.body.map(p=>p.text());
 const layout=[expected.slice(0,2).join('\n'),code,'各站：','请认真执行。',signed+'\n2026年2月6日','（此件公开发布）'];
 if(source.paras.length!==layout.length||JSON.stringify(paragraphs)!==JSON.stringify(layout))
  throw Error('dispatch DOCX paragraphs '+JSON.stringify(paragraphs));
 for(const i of [0,4]){
  const breaks=wordStyle.all(source.body[i].node,'br');
  if(breaks.length!==1||!['','textWrapping'].includes(wordStyle.attr(breaks[0],'type')))
   throw Error('dispatch DOCX line break '+i);
 }
 const raw=[...pkg.doc.getElementsByTagNameNS('*','p')].map(p=>p.textContent);
 if(raw[0]!==expected[0]+expected[1])throw Error('dispatch DOCX title');
 const ps=[...paragraphs[0].split('\n'),...raw.slice(1)];
 if(JSON.stringify(ps)!==JSON.stringify(expected))throw Error('dispatch DOCX order '+JSON.stringify(ps));
 const copy=await wordLetter.convert(source);
 if(!source.dispatchCopy||source.dispatchMarker!=='LA_dispatchGeneratedFixedYear'||
    !['kind','title','issuer','dept','date','to','body'].every(key=>copy[key]===d[key])||
    copy.dispatch.prefix!==d.dispatch.prefix||copy.dispatch.year!=='2025'||copy.dispatch.serial!=='41'||!copy.dispatch.note)
  throw Error('dispatch DOCX form round trip');
 const {file,count}=await fixedLayout.exportFile(m,{proof:true});
 if(file.type!=='application/ofd'||count!==1||!file.size)throw Error('dispatch proof OFD');
 $('dispatchLayout').value='red';
 $('dispatchLayout').dispatchEvent(new Event('change',{bubbles:true}));
 if(!projectUI.check()||!$('sheets').querySelector('.docRule')||rendered()[1]!==code||rendered()[2]!==signed)
  throw Error('dispatch red heading');
 if(await window.letterFinishWrites()!=='')throw Error('dispatch save');
 return {publicRows:ps.length,docx:word.size,proof:file.size,pages:count,red:true};
}
async function testOFD(){
 const draft={...projectDocs.blank('公告'),standard:'government',layout:'red',title:'关于示例园区安全检查的公告',
  issuer:'示例办公室',dept:'',date:'2026-08-03',to:'各单位：',number:'示办〔2026〕1号',
  gov:{classification:'公开',urgency:'加急',signer:'示例甲',reserve:true},embed:false,
  body:'一、检查要求\n（一）检查范围\n1.现场核对\n（1）按时反馈\n'+
    Array.from({length:32},(_,i)=>'请于 '+(i+1)+' 日逐项核对 A4 纸 & 台账。').join('\n')};
 if(!projectUI.openDraft(draft,true))throw Error('open government notice');
 const expected=JSON.stringify(projectUI.get());
 const model=projectUI.check();if(!model)throw Error($('report').textContent);
 const {file,count,fonts}=await fixedLayout.exportFile(model,{proof:true});
 if(file.type!=='application/ofd'||count<2||fonts.length!==2||JSON.stringify(projectUI.get())!==expected)
  throw Error('fixed layout must not mutate the source');
 download(file,'unsigned.ofd');
 return {count,bytes:file.size};
}
// Drive the installed button with a synthetic choice in place of GTK's
// interactive dialog. The sandbox, IPC, printing and filesystem are real.
async function clickPDF(){
 const button=$('printPdf');
 if(button.disabled||button.querySelector('span').textContent!=='导出 PDF')throw Error('missing PDF control');
 const snapshot=()=>JSON.stringify(projectUI.active?projectUI.get():getDraft());
 const before=snapshot();
 button.click();
 while(button.disabled)await new Promise(resolve=>setTimeout(resolve,20));
 if(snapshot()!==before||document.body.classList.contains('preparingPrint')||window.previewPDFCurrent)
  throw Error('PDF changed document or left pending state');
 return {message:$('flash').textContent,pages:$('sheets').childElementCount};
}
async function checkPDF(win,name,negative=false){
 const wc=win.webContents,file=path.join(out,name+'.pdf'),original=dialog.showSaveDialog;
 async function save(result,expect){
  let dialogs=0;
  dialog.showSaveDialog=async(parent,options)=>{
   assert.equal(parent,win);
   assert.deepEqual(options.filters[0].extensions,['pdf']);
   dialogs++;
   return result();
  };
  const detail=await wc.executeJavaScript('('+clickPDF.toString()+')()',true);
  assert.equal(dialogs,1,detail.message);
  assert.match(detail.message,expect);
  return detail.pages;
 }
 try{
  if(negative){
   assert.equal(await wc.executeJavaScript('window.savePreviewPDF()'),'changed');
   await save(()=>({canceled:true}),/已取消/);
   await save(()=>({filePath:path.join(out,'absent','test.pdf')}),/未能保存/);
   await save(async()=>{
    await wc.executeJavaScript('document.getElementById("body").dispatchEvent(new Event("input",{bubbles:true}))');
    return {filePath:file};
   },/已变动/);
   assert.ok(!fs.existsSync(file));
  }
  const pages=await save(()=>({filePath:file.slice(0,-4)}),/已另存 A4 PDF/);
  assert.equal(fs.statSync(file).mode&0o777,0o600);
  const sha=digest(file);
  if(negative){
   await save(()=>({filePath:file}),/同名文件已保留/);
   assert.equal(digest(file),sha);
   assert.ok(!fs.readdirSync(out).some(f=>f.endsWith('.tmp')));
   assert.equal(await wc.executeJavaScript('window.letterFinishWrites()'),'');
  }
  console.log('installed PDF',JSON.stringify({name,pages,sha256:sha,negative}));
  return pages;
 }finally{dialog.showSaveDialog=original}
}
// Candidate-only real Electron window fixture; run after the original exports.
async function testInstalledCompletion(wc){
 const prepare=async()=>{
  await songReady;await document.fonts.ready;
  projectUI.choose('工作联系函');
  restore({...getDraft(),subject:'离线联想测试函',org:'合成单位',to:'合成收文单位',seq:'124',embed:false,body:'',blocks:[]});
  const field=$('body');field.focus();field.setSelectionRange(0,0);
  field.scrollIntoView({block:'center',inline:'nearest'});
 };
 await wc.executeJavaScript('('+prepare.toString()+')()',true);
 await wc.insertText('请协助提供拟移交');
 const ghost=async()=>{
  const end=performance.now()+8000;
  for(;;){
   const field=$('body'),g=document.querySelector('.letterCompletionGhost:not([hidden])');
   if(g){
    const r=g.getBoundingClientRect(),e=field.closest('.editor').getBoundingClientRect();
    return {body:field.value,ghost:g.textContent,visible:r.left>=0&&r.right<=innerWidth&&r.top>=e.top&&r.bottom<=e.bottom,
     draft:getDraft().body,preview:$('sheets').textContent.includes('资料清单。')};
   }
   if(performance.now()>end)throw Error('installed caret ghost not visible');
   await new Promise(r=>setTimeout(r,30));
  }
 };
 const result=await wc.executeJavaScript('('+ghost.toString()+')()',true);
 assert.deepEqual(result,{body:'请协助提供拟移交',ghost:'资料清单。',visible:true,draft:'请协助提供拟移交',preview:false});
 // Use Electron's real renderer keyboard path; acceptance must be one
 // editable transaction and the exact suffix only.
 wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});
 wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
 const accepted=await wc.executeJavaScript(`new Promise((resolve,reject)=>{
  const end=performance.now()+8000;const timer=setInterval(()=>{
   if($('body').value==='请协助提供拟移交资料清单。'){clearInterval(timer);resolve(getDraft().body)}
   else if(performance.now()>end){clearInterval(timer);reject(Error('installed Tab acceptance failed'))}
  },25)
 })`,true);
 assert.equal(accepted,'请协助提供拟移交资料清单。');
 wc.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['control']});
 wc.sendInputEvent({type:'keyUp',keyCode:'Z',modifiers:['control']});
 const undone=await wc.executeJavaScript(`new Promise((resolve,reject)=>{
  const end=performance.now()+8000;const timer=setInterval(()=>{
   if($('body').value==='请协助提供拟移交'){clearInterval(timer);resolve(true)}
   else if(performance.now()>end){clearInterval(timer);reject(Error('installed undo failed'))}
  },25)
 })`,true);
 assert.equal(undone,true);
 // Multi-line caret and fourth-batch term in the real installed renderer.
 const reset=async()=>{
  const f=$('body');f.style.height='250px';f.value='';f.focus();f.setSelectionRange(0,0);
  f.dispatchEvent(new Event('input',{bubbles:true}));f.scrollIntoView({block:'center',inline:'nearest'});
 };
 const waitValue=async expected=>{const end=performance.now()+8000;while($('body').value!==expected){if(performance.now()>end)throw Error('installed Tab acceptance failed');await new Promise(r=>setTimeout(r,25));}return $('body').value;};
 const measure=async()=>{
  const end=performance.now()+8000;
  for(;;){
   const f=$('body'),g=document.querySelector('.letterCompletionGhost:not([hidden])');if(g&&getDraft().body===f.value){
    const a=f.getBoundingClientRect(),b=g.getBoundingClientRect(),line=parseFloat(getComputedStyle(f).lineHeight),scale=a.height/f.offsetHeight;
    return {value:f.value,suffix:g.textContent,logicalY:(b.top-a.top)+f.scrollTop*scale,line:line*scale,inside:b.top>=a.top&&b.bottom<=a.bottom,
      mirrorEmpty:document.querySelector('.letterCompletionMirror').textContent==='',draft:getDraft().body,shown:$('sheets').textContent.includes(f.value.split('\n').pop()+g.textContent)};
   }
   if(performance.now()>end)throw Error('installed multiline ghost not visible');
   await new Promise(r=>setTimeout(r,25));
  }
 };
 await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText('消防');
 const first=await wc.executeJavaScript('('+measure.toString()+')()',true);
 await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText('合成事项。\n\n消防');
 const multi=await wc.executeJavaScript('('+measure.toString()+')()',true);
 assert.equal(first.suffix,'系统');assert.equal(multi.suffix,'系统');
 assert.equal(multi.value,'合成事项。\n\n消防');assert(multi.inside&&multi.mirrorEmpty&&!multi.shown);assert.equal(multi.draft,multi.value);
 assert(Math.abs(multi.logicalY-first.logicalY-2*multi.line)<4,JSON.stringify({first,multi}));
 wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
 assert.equal(await wc.executeJavaScript('('+waitValue.toString()+')('+JSON.stringify('合成事项。\n\n消防系统')+')',true),'合成事项。\n\n消防系统');
 await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText('现场核查，电能计量回');
 const term=await wc.executeJavaScript('('+measure.toString()+')()',true);
 assert.equal(term.suffix,'路');assert(!term.shown);assert.equal(term.draft,term.value);assert.equal(term.value,'现场核查，电能计量回');
 wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
 assert.equal(await wc.executeJavaScript('('+waitValue.toString()+')('+JSON.stringify('现场核查，电能计量回路')+')',true),'现场核查，电能计量回路');
 // Independently exercise one exact new fifth/sixth-batch term in the actual
 // installed renderer, including no draft/preview mutation before acceptance.
 for(const [before,suffix] of [['现场核查，值守交接清','单'],['现场发现，地坪漆起','皮']]){
  await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText(before);
  const added=await wc.executeJavaScript('('+measure.toString()+')()',true);
  assert.equal(added.value,before);assert.equal(added.suffix,suffix);assert.equal(added.draft,before);assert(!added.shown);
  wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  assert.equal(await wc.executeJavaScript('('+waitValue.toString()+')('+JSON.stringify(before+suffix)+')',true),before+suffix);
 }
 console.log('PASS installed fifth/sixth original terms, non-mutating ghost and real acceptance');
 // Retain the old exact default that collided in the seventh-batch draft,
 // as well as one genuinely new term in the native installed renderer.
 for(const [before,suffix] of [['请将相关处理情况','书面反馈。'],['现场核查，门锁锁舌卡','滞']]){
  await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText(before);
  const added=await wc.executeJavaScript('('+measure.toString()+')()',true);
  assert.equal(added.value,before);assert.equal(added.suffix,suffix);assert.equal(added.draft,before);assert(!added.shown);
  wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  assert.equal(await wc.executeJavaScript('('+waitValue.toString()+')('+JSON.stringify(before+suffix)+')',true),before+suffix);
 }
 await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText('请将相关处理情况及后续安排及');
 assert.equal(await wc.executeJavaScript(`new Promise(resolve=>setTimeout(()=>resolve(!document.querySelector('.letterCompletion:not([hidden])')),350))`,true),true);
 console.log('PASS installed seventh term, retained old singular default and withdrawn conflicting phrase');
 // Eighth-batch education/public-service terms are the same source used by
 // the portable proof, and must remain absent from the draft until accepted.
 for(const [before,suffix] of [['实验室设备台','账'],['建议结合教学安排明确设施检修时','段。']]){
  await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText(before);
  const added=await wc.executeJavaScript('('+measure.toString()+')()',true);
  assert.equal(added.value,before);assert.equal(added.suffix,suffix);assert.equal(added.draft,before);assert(!added.shown);
  wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  assert.equal(await wc.executeJavaScript('('+waitValue.toString()+')('+JSON.stringify(before+suffix)+')',true),before+suffix);
 }
 await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText('办公设备');
 const explicit=await wc.executeJavaScript(`new Promise((resolve,reject)=>{const end=performance.now()+8000,timer=setInterval(()=>{
   const el=document.querySelector('.letterCompletion:not([hidden])');if(el){clearInterval(timer);resolve({source:el.dataset.candidateSource,choices:[...el.querySelectorAll('.letterCompletionAlternatives button')].map(x=>x.textContent),noGhost:!document.querySelector('.letterCompletionGhost:not([hidden])'),value:$('body').value,draft:getDraft().body});}
   else if(performance.now()>end){clearInterval(timer);reject(Error('installed eighth-batch explicit choices missing'));}},25)})`,true);
 assert.deepEqual(explicit,{source:'general-choices',choices:['报废','调拨','领用'],noGhost:true,value:'办公设备',draft:'办公设备'});
 wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
 assert.equal(await wc.executeJavaScript(`new Promise(resolve=>setTimeout(()=>resolve($('body').value),200))`,true),'办公设备');
 console.log('PASS installed eighth terms and explicit alternatives have no guessed Tab default');
 // Ninth/tenth approved data: test the installed native editor against two
 // new exact completions and a new genuinely ambiguous input.
 for(const [before,suffix] of [['档案归还登','记'],['质量抽查点','位'],['烦请协助核对有关检验记录及对应设备资','料。']]){
  await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText(before);
  const added=await wc.executeJavaScript('('+measure.toString()+')()',true);
  assert.equal(added.value,before);assert.equal(added.suffix,suffix);assert.equal(added.draft,before);assert(!added.shown);
  wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  assert.equal(await wc.executeJavaScript('('+waitValue.toString()+')('+JSON.stringify(before+suffix)+')',true),before+suffix);
 }
 await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText('议案审议');
 const newChoices=await wc.executeJavaScript(`new Promise((resolve,reject)=>{const end=performance.now()+8000,timer=setInterval(()=>{
   const el=document.querySelector('.letterCompletion:not([hidden])');if(el){clearInterval(timer);resolve({source:el.dataset.candidateSource,choices:[...el.querySelectorAll('.letterCompletionAlternatives button')].map(x=>x.textContent),noGhost:!document.querySelector('.letterCompletionGhost:not([hidden])'),value:$('body').value,draft:getDraft().body});}
   else if(performance.now()>end){clearInterval(timer);reject(Error('installed tenth-batch explicit choices missing'));}},25)})`,true);
 assert.deepEqual(newChoices,{source:'general-choices',choices:['意见','程序'],noGhost:true,value:'议案审议',draft:'议案审议'});
 wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
 assert.equal(await wc.executeJavaScript(`new Promise(resolve=>setTimeout(()=>resolve($('body').value),200))`,true),'议案审议');
 console.log('PASS installed ninth/tenth terms and explicit alternatives have no guessed Tab default');
 // Eleventh/twelfth exact approved entries: preserve the independent
 // installed-app acceptance boundary and common-prefix/ambiguity policy.
 for(const [before,suffix] of [['幕墙胶缝开','裂'],['隔油池清','掏'],['车道反','光']]){
  await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText(before);
  const added=await wc.executeJavaScript('('+measure.toString()+')()',true);
  assert.equal(added.value,before);assert.equal(added.suffix,suffix);assert.equal(added.draft,before);assert(!added.shown);
  wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  assert.equal(await wc.executeJavaScript('('+waitValue.toString()+')('+JSON.stringify(before+suffix)+')',true),before+suffix);
 }
 for(const [before,options] of [['承接查验',['点位','签认','范围','资料']],['回风口',['积灰','遮挡']]]){
  await wc.executeJavaScript('('+reset.toString()+')()',true);await wc.insertText(before);
  const choices=await wc.executeJavaScript(`new Promise((resolve,reject)=>{const end=performance.now()+8000,timer=setInterval(()=>{
   const el=document.querySelector('.letterCompletion:not([hidden])');if(el){clearInterval(timer);resolve({source:el.dataset.candidateSource,choices:[...el.querySelectorAll('.letterCompletionAlternatives button')].map(x=>x.textContent),noGhost:!document.querySelector('.letterCompletionGhost:not([hidden])'),value:$('body').value,draft:getDraft().body});}
   else if(performance.now()>end){clearInterval(timer);reject(Error('installed final-batch explicit choices missing'));}},25)})`,true);
  assert.deepEqual(choices,{source:'general-choices',choices:options,noGhost:true,value:before,draft:before});
  wc.sendInputEvent({type:'keyDown',keyCode:'Tab'});wc.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  assert.equal(await wc.executeJavaScript(`new Promise(resolve=>setTimeout(()=>resolve($('body').value),200))`,true),before);
 }
 console.log('PASS installed eleventh/twelfth unique, common-prefix and explicitly ambiguous terms');


 // The settings use only fixed public candidate IDs and counters. Verify
 // default-off in this isolated synthetic profile; detailed opt-in/2s/undo
 // behavior is separately exercised by the original hosted/browser fixture.
 assert.equal(await wc.executeJavaScript(`localStorage.getItem('letter.completion.preferences.v1')`,true),null);
 await wc.executeJavaScript("$('letterLearnSettings').click()",true);
 assert.equal(await wc.executeJavaScript("$('letterLearnDialog').open&&!$('letterLearnToggle').checked",true),true);
 await wc.executeJavaScript("$('letterLearnClose').click();$('body').style.height=''",true);
 console.log('PASS installed multiline ghost, fourth-batch term, explicit default-off preferences');
 console.log('PASS installed Electron caret ghost, read-only candidate, real Tab acceptance and Undo');
}
app.on('browser-window-created',(_,win)=>{
 const wc=win.webContents,errors=[];
 // Electron 31 reports numeric severity. Newer hosts use structured events.
 wc.on('console-message',(event,details,message)=>{
  const error=event.level==='error'?event.message:details?.level==='error'?details.message:details===3?message:null;
  if(error!==null)errors.push(String(error).slice(0,180));
 });
 wc.on('render-process-gone',(_,why)=>bailout(why));
 wc.on('did-fail-load',(_,code,detail)=>bailout([code,detail]));
 wc.once('did-finish-load',async()=>{
  try{
   assert.equal(wc.getURL(),'letterapp://editor/index.html');
   // Historical released package rootfs tests intentionally do not require new files.
   if(!process.env.LETTER_LINUX_TAG){
    const d=require(root+'/desktop.cjs');
    const packaged=JSON.parse(fs.readFileSync(root+'/package.json','utf8'));
    const entry=fs.readFileSync('/usr/share/applications/letter-assistant-preview.desktop','utf8');
    assert.equal(packaged.desktopName,d.desktopName);
    assert.match(entry,/^StartupWMClass=letter-assistant-preview$/m);
    assert.equal(d.profile({XDG_CURRENT_DESKTOP:'Deepin'}),'dde');
    assert.equal(d.profile({XDG_CURRENT_DESKTOP:'UKUI'}),'ukui');
    const help=Menu.getApplicationMenu().items.find(item=>item.label==='帮助');
    assert.ok(help?.submenu.items.some(item=>item.label==='桌面兼容性'));
    console.log('PASS installed desktop identity and native compatibility menu; not a DDE/UKUI session test');
   }

   if(loong){
    // Verify the running port also applied process isolation in the guest.
    const status=fs.readFileSync('/proc/'+wc.getOSProcessId()+'/status','utf8');
    assert.match(status,/^Seccomp:\s*2$/m,'missing renderer seccomp filter');
    assert.match(status,/^NoNewPrivs:\s*1$/m,'renderer permits new privileges');
    console.log('PASS sandboxed renderer',cpu,stage);
   }
   const last=wc.getLastWebPreferences();
   assert.ok(last.sandbox&&!last.nodeIntegration&&last.contextIsolation&&last.webSecurity);
   await require('./enter-editor.cjs').enter(wc,stage==='restore'?'离线测试函':'');
   const file=path.join(out,stage+'.docx');
   // Never let duplicate/unexpected synthetic downloads open a second modal.
   // The expected request temporarily replaces this guard until its real event.
   if(!process.env.LETTER_LINUX_TAG)dialog.showSaveDialogSync=()=>{
    errors.push('unexpected native download picker');throw Error('unexpected native download picker');
   };
   const originalMessage=dialog.showMessageBox,warnings=[];
   if(!process.env.LETTER_LINUX_TAG)dialog.showMessageBox=async(parent,opts)=>{
    warnings.push({sameWindow:parent===win,message:opts.message});return {response:0};
   };
   async function waitPublished(dir){
    for(let i=0;i<500&&fs.existsSync(dir);i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(fs.existsSync(dir),false,'download staging directory was not removed');
   }
   function staged(item,target){
    const temp=item.getSavePath(),dir=path.dirname(temp);
    assert.notEqual(temp,target);
    assert.equal(path.dirname(dir),path.dirname(target));
    assert.match(path.basename(dir),/^\.letter-export-[a-zA-Z0-9]{6}$/);
    assert.equal(fs.statSync(dir).mode&0o777,0o700);
    assert.equal(temp,path.join(dir,'payload'));
    assert.equal(fs.statSync(temp).mode&0o777,0o600);
    assert.equal(fs.existsSync(target),false);
    return dir;
   }
   function saving(target){
    // Candidate uses the documented synchronous picker wrapper. Inject only
    // the synthetic selection; the actual DownloadItem/path/file are real.
    const historical=!!process.env.LETTER_LINUX_TAG;
    const original=dialog.showSaveDialogSync;
    let picks=0,pickerError;
    if(!historical)dialog.showSaveDialogSync=(parent,opts)=>{
     try{
      assert.equal(++picks,1);
      assert.equal(parent,win);
      assert.ok(opts.properties?.includes('showOverwriteConfirmation'));
      assert.ok(!Object.prototype.hasOwnProperty.call(opts,'showOverwriteConfirmation'));
      assert.equal(opts.title,'另存文件');
      assert.equal(path.dirname(opts.defaultPath),userDownloads);
      assert.ok(path.basename(opts.defaultPath).endsWith(path.extname(target)));
      return target;
     }catch(error){pickerError=error;throw error}
    };
    return new Promise((resolve,reject)=>session.defaultSession.once('will-download',(e,item,from)=>{
     try{
      if(pickerError)throw pickerError;
      if(e.defaultPrevented||from!==wc)throw Error('unexpected save origin');
      let dir;
      if(historical)item.setSavePath(target);
      else{
       assert.equal(picks,1);
       dir=staged(item,target);
      }
      item.once('done',async(_,state)=>{
       try{
        assert.equal(state,'completed');
        if(!historical){
         const bytes=item.getReceivedBytes(),hash=digest(item.getSavePath());
         await waitPublished(dir);
         assert.deepEqual(warnings,[]);
         assert.equal(fs.statSync(target).mode&0o777,0o600);
         assert.equal(fs.statSync(target).size,bytes);
         assert.equal(digest(target),hash);
         console.log('PASS actual download item staged then published byte-identically at chosen path',path.extname(target));
        }
        resolve();
       }catch(error){reject(error)}
      });
     }catch(error){e.preventDefault();reject(error)}
     finally{dialog.showSaveDialogSync=original}
    }));
   }
   const saved=saving(file);
   const [report]=await Promise.all([
    wc.executeJavaScript('('+testPage.toString()+')('+JSON.stringify(stage)+')',true),saved
   ]);
   assert.ok(report.worker&&report.pages>0);
   assert.equal(fs.statSync(file).size,report.wordBytes);
   if(stage==='write'&&!process.env.LETTER_LINUX_TAG){
    const original=dialog.showSaveDialogSync;
    const sentinel=path.join(userDownloads,'cancel-sentinel.docx');
    fs.writeFileSync(sentinel,'existing synthetic file',{flag:'wx'});
    const expected=digest(sentinel);
    for(const mode of ['cancel','error']){
     let calls=0,pickerError;
     dialog.showSaveDialogSync=(parent,opts)=>{
      try{
       assert.equal(++calls,1);assert.equal(parent,win);
       assert.equal(opts.defaultPath,sentinel);
       assert.ok(opts.properties?.includes('showOverwriteConfirmation'));
       assert.ok(!Object.prototype.hasOwnProperty.call(opts,'showOverwriteConfirmation'));
      }catch(error){pickerError=error;throw error}
      if(mode==='error')throw Error('synthetic chooser failed');
      return undefined;
     };
     const cancelled=new Promise((resolve,reject)=>session.defaultSession.once('will-download',(e,item,from)=>{
      try{
       if(pickerError)throw pickerError;
       assert.equal(from,wc);assert.equal(calls,1);assert.equal(e.defaultPrevented,true);
       assert.equal(item.getSavePath(),'');
       resolve();
      }catch(error){e.preventDefault();reject(error)}
      finally{dialog.showSaveDialogSync=original}
     }));
     await Promise.all([wc.executeJavaScript(`(()=>{
      const a=document.createElement('a'),u=URL.createObjectURL(new Blob(['synthetic'],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
      a.download='cancel-sentinel.docx';a.href=u;document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(u),3000);
     })()`,true),cancelled]);
     assert.equal(digest(sentinel),expected);
    }
    assert.equal(warnings.length,1);
    assert.equal(warnings[0].sameWindow,true);
    assert.match(warnings.shift().message,/未能保存/);
    fs.unlinkSync(sentinel);
    console.log('PASS actual native download cancellation and chooser error; existing synthetic file untouched');
    // After the real chooser returns but before Chromium writes, another
    // process wins the target. Closing must not race a pending export.
    dialog.showSaveDialogSync=()=>sentinel;
    const conflict=new Promise((resolve,reject)=>session.defaultSession.once('will-download',(e,item,from)=>{
     try{
      assert.equal(from,wc);assert.ok(!e.defaultPrevented);
      const dir=staged(item,sentinel);
      fs.writeFileSync(sentinel,'existing synthetic file',{flag:'wx'});
      win.close();
      assert.equal(win.isDestroyed(),false);
      item.once('done',async(_,state)=>{
       try{
        assert.equal(state,'completed');
        await waitPublished(dir);
        assert.equal(digest(sentinel),expected);
        assert.equal(warnings.length,2);
        assert.ok(warnings.every(w=>w.sameWindow));
        assert.match(warnings.shift().message,/正在另存/);
        assert.match(warnings.shift().message,/同名文件已保留/);
        resolve();
       }catch(error){reject(error)}
      });
     }catch(error){e.preventDefault();reject(error)}
     finally{dialog.showSaveDialogSync=original}
    }));
    await Promise.all([wc.executeJavaScript(`(()=>{
     const a=document.createElement('a'),u=URL.createObjectURL(new Blob(['different synthetic payload']));
     a.download='cancel-sentinel.docx';a.href=u;document.body.append(a);a.click();a.remove();
     setTimeout(()=>URL.revokeObjectURL(u),3000);
    })()`,true),conflict]);
    fs.unlinkSync(sentinel);
    console.log('PASS actual installed export rejects a late target collision and defers window close');
   }
   if(stage==='restore'){
    const photoPages=await checkPDF(win,'photos',true);
    // Exercise the actual installed editor and its restored pictures. Only the
    // test runner injects the gestures. Never invoke a renderer to make it pass.
    const live=await wc.executeJavaScript('('+previewInput.toString()+')({id:"body",label:"离线联系函"})',true);
    assert.equal(live.id,'body');
    assert.equal(await wc.executeJavaScript('window.letterFinishWrites()'),'');
    assert.deepEqual(await wc.executeJavaScript('getDraft().blocks.map(b=>b.caption)'),['图注1','图注2','图注3','图注4']);
    console.log('PASS installed Linux preview on four-photo draft, synthetic input',JSON.stringify(live));
    const ofd=path.join(out,'unsigned.ofd'),fixed=saving(ofd);
    const [details]=await Promise.all([wc.executeJavaScript('('+testOFD.toString()+')()',true),fixed]);
    assert.equal(fs.statSync(ofd).size,details.bytes);
    const noticePages=await checkPDF(win,'notice');
    assert.equal(noticePages,details.count);
    fs.writeFileSync(path.join(out,'preview.json'),JSON.stringify({photoPages,noticePages}));
    console.log('installed OFD',JSON.stringify({...details,sha256:digest(ofd)}));
    if(!process.env.LETTER_LINUX_TAG){
     const dispatch=await wc.executeJavaScript('('+testDispatch.toString()+')()',true);
     assert.equal(dispatch.publicRows,7);
     console.log('PASS installed dispatch notice',JSON.stringify(dispatch));
     await testInstalledCompletion(wc);
    }
   }
   dialog.showMessageBox=originalMessage;
   assert.deepEqual(warnings,[]);
   assert.deepEqual(errors,[]);
   console.log('installed editor',JSON.stringify({...report,sha256:digest(file)}));
   win.close();
  }catch(e){console.error(errors);bailout(e)}
 });
});
require(root+'/main.cjs');
