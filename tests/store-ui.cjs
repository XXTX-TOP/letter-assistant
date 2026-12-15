'use strict';
// Only synthetic inputs. Read downloads from Playwright's temporary storage,
// which is discarded on context close. No screenshots, profiles or uploads.
require('./hosted-only.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');

const url=pathToFileURL(process.argv[2]||'dist/mac-store/LetterAssistant.html').href;
const errors=[];
let stage='startup';
setTimeout(()=>{console.error('Store editor timed out at '+stage);process.exit(1)},210000).unref();

async function launchPage(browser,desktop=false){
 const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:940}});
 p.setDefaultTimeout(8500);
 p.on('request',r=>{if(/^(?:https?|wss?):/i.test(r.url()))errors.push(stage+': unexpected network request')});
 p.on('websocket',()=>errors.push(stage+': unexpected socket'));
 p.on('pageerror',e=>errors.push(stage+': '+e.stack));
 p.on('dialog',d=>d.accept());
 if(desktop)await p.addInitScript(()=>{
  // Exercise the Mac adapter without granting it any native or network access.
  window.storeMessages=[];
  window.webkit={messageHandlers:{
   letterDesktop:{postMessage(m){window.storeMessages.push(m)}},
   layoutProof:{postMessage(){throw Error('unexpected native proof request')}}
  }};
 });
 await p.goto(url);
 await p.waitForSelector('#sheets .paper');
 await p.evaluate(async()=>{await songReady;await document.fonts.ready;await new Promise(requestAnimationFrame)});
 assert.equal(await p.getAttribute('html','data-channel'),'app-store');
 assert.equal(await p.locator('#peerButton').count(),0);
 assert(await p.evaluate(()=>!window.letterPeers&&!window.webkit?.messageHandlers?.letterPeer));
 assert.deepEqual(errors,[]);
 return p;
}

async function proof(p,desktop){
 await p.click('#layoutProofButton');
 await p.waitForSelector('#layoutLab #proofJson');
 assert.equal(await p.isVisible('#proofPdf'),desktop);
 for(const id of ['proofCount','proofWord','proofWps'])assert(!await p.isVisible('#'+id),id);
 await p.click('#proofClose');
}

async function catalog(p){
 const {names,variants,forms}=await p.evaluate(()=>({
  names:templatePreset.allKinds(),variants:projectContract.variants,forms:[...workForms.records.keys()]
 }));
 assert(names.length>=145&&new Set(names).size===names.length);
 for(const name of ['工作联系函','户内整改日报','对外通知','会议通知','会议纪要','约谈记录表',
  '电梯月度维保安排表','考核单','警告通知书','项目合同',...forms])assert(names.includes(name),name);
 assert(variants.length>0);
 const cases=names.flatMap(name=>name==='项目合同'?variants.map(type=>[name,type]):[[name,'']]);
 for(const [name,type] of cases){
  stage=name+' '+type;
  await p.evaluate(async([kind,variant])=>{
   if(!projectUI.choose(kind,null,false,variant))throw Error('switch rejected');
   await new Promise(requestAnimationFrame);
   const doc=projectUI.active?projectUI.get():getDraft();
   if(projectUI.kind!==kind||templatePreset.kind(doc)!==kind)throw Error('stale editor');
   // The renderer can catch exceptions and leave the last successful page on screen.
   if(!$('report').hidden)throw Error($('report').textContent);
   if(!document.querySelector('#sheets .paper'))throw Error('empty preview');
   if(document.querySelector('#sheets img[src],#wfLogo'))throw Error('unexpected template artwork');
   if(doc.embed||doc.org||doc.branch||doc.issuer||doc.dept||doc.daily?.project||doc.sheet?.issuer)
    throw Error('unexpected company, project or font default');
   if(doc.noticeLogos&&Object.values(doc.noticeLogos).some(mark=>mark!=='none'))throw Error('preselected logo');
   if(variant&&(doc.contract.type!==variant||doc.contract.watermark))throw Error('incorrect contract defaults');
   const saved=templatePreset.create(doc,'合成模板');
   const reopened=templatePreset.start(JSON.parse(JSON.stringify(saved)));
   if(templatePreset.kind(reopened)!==kind)throw Error('template did not round-trip');
  },[name,type]);
  assert.deepEqual(errors,[]);
 }
 stage='preserve independent edition form IDs';
 await p.evaluate(()=>{
  for(const form of [...workForms.engineering,workForms.records.get(workForms.incident)]){
   const draft=projectDocs.blank(form.kind);
   const code='RC-'+(form.id===12?'ZW-':'GW-')+form.id;
   draft.recordCode=code;
   const source=JSON.stringify(draft);
   const reopened=projectDocs.normalize(JSON.parse(source));
   if(!projectUI.choose(form.kind,reopened))throw Error('cannot import '+form.kind);
   const live=projectUI.get();
   if(live.recordCode!==code||projectDocs.model(live).header?.code!==code||
      !workForms.fileName(live).includes(code)||document.querySelector('.wfCode b')?.textContent!==code)
    throw Error('legacy code lost in '+form.kind);
   if(source!==JSON.stringify(draft)||projectDocs.blank(form.kind).recordCode!=='FORM-'+form.id)
    throw Error('legacy number leaked into new form');
   let rejected=false;
   try{projectDocs.normalize({...draft,recordCode:form.id===45?'RC-GW-46':'RC-GW-45'})}
   catch(e){rejected=/编号/.test(e.message)}
   if(!rejected)throw Error('accepted mismatched code');
  }
 });
 console.log('Checked '+names.length+' catalog entries including '+variants.length+' contract variants.');
}

async function download(p,button){
 const [item]=await Promise.all([p.waitForEvent('download'),p.click(button)]);
 assert.equal(await item.failure(),null);
 return {name:item.suggestedFilename(),buffer:await fs.readFile(await item.path())};
}

async function word(p,text,logo=''){
 const file=await download(p,'#export');
 assert.match(file.name,/\.docx$/i);
 await p.setInputFiles('#storeOutput',{...file,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
 await p.evaluate(async({text,logo})=>{
  const pkg=await wordArchive.open($('storeOutput').files[0]);
  if(!pkg.doc.documentElement.textContent.includes(text))throw Error('exported body is stale');
  if(pkg.paths.some(name=>name.startsWith('word/fonts/')))throw Error('unexpected embedded fonts');
  const media=pkg.paths.filter(name=>name.startsWith('word/media/'));
  if(media.length!==(logo?1:0))throw Error('unexpected export media');
  if(logo){
   const data=await pkg.resource(media[0]),raw=atob(logo.split(',')[1]);
   if(raw.length!==data.length||!data.every((value,i)=>value===raw.charCodeAt(i)))throw Error('wrong PNG');
   const rels=pkg.xml('word/_rels/header1.xml.rels');
   if(![...rels.getElementsByTagNameNS('*','Relationship')].some(r=>'word/'+r.getAttribute('Target')===media[0]))
    throw Error('missing header image relationship');
   if(!pkg.xml('word/header1.xml').getElementsByTagNameNS('*','drawing').length)throw Error('empty header');
  }
  await filing.flush();
 },{text,logo});
 return file.buffer;
}

async function exercise(p){
 const letter='合成函件正文，请核对测试记录。',body='这是旧版模板的合成通知正文。',issuer='模拟甲区服务中心';
 const empty=await p.evaluate(()=>{
  const el=document.createElement('input');el.type='file';el.hidden=true;el.id='storeOutput';document.body.append(el);
  const {org,branch,to,embed}=getDraft();
  return [projectUI.kind,org,branch,to,embed,residentNotices.centers.length];
 });
 assert.deepEqual(empty,['工作联系函','','','',false,0]);
 await proof(p,false);
 stage='user-defined project names without a fixed customer list';
 await p.evaluate(()=>{
  const a={...projectDocs.blank('对外通知'),issuer:'清溪里社区服务中心',dept:''};
  const b={...a,issuer:'云水苑客户服务中心'};
  const c={...a,body:'项目名称：云水苑，现场情况待核。'};
  const before=JSON.stringify([a,b,c]);
  if(templatePreset.reuseWarning(a,{...a,issuer:'清 溪 里物业服务中心'}))throw Error('same project');
  if(!/清溪里.*云水苑/.test(templatePreset.reuseWarning(b,a)))throw Error('missing reuse warning');
  for(const body of [c.body,'项目简称:云水苑;','已记录。\r\n项目：云水苑\r\n待核。','项目：云水苑、待复查']){
   if(!templatePreset.reuseWarning({...a,body},a).includes('不同项目'))throw Error('missing mixed project warning');
  }
  if(templatePreset.reviewFields({...a,body:'请核对项目计划，责任单位待核。'}).sites.size!==1)
   throw Error('normal text was treated as another project');
  if(before!==JSON.stringify([a,b,c]))throw Error('project check changed the originals');
 });
 await catalog(p);
 stage='letter layouts and export';
 if(await p.isVisible('#railShow'))await p.click('#railShow');
 await p.locator('#quickTypes').getByRole('button',{name:'工作联系函',exact:true}).click();
 assert.equal(await p.evaluate(()=>projectUI.kind),'工作联系函');
 if(!await p.locator('#more').evaluate(el=>el.open))await p.click('#more summary');
 const layouts=await p.locator('#template option').evaluateAll(nodes=>nodes.map(el=>el.value));
 for(const value of [...layouts,'legacy']){
  await p.selectOption('#template',value);
  await p.evaluate(()=>new Promise(requestAnimationFrame));
  assert.equal(await p.locator('#sheets img[src]').count(),0);
 }
 await p.fill('#org','合成发函单位');await p.fill('#to','合成收函单位');await p.fill('#seq','8');
 await p.fill('#subject','关于合成资料的函');await p.fill('#body',letter);
 const first=await word(p,letter);

 stage='legacy project template';
 const old=await p.evaluate(({body,issuer})=>({
  format:'project-template/v1',name:'旧版合成样表',options:{rows:true,organization:true,wording:true},
  draft:{...projectDocs.blank('对外通知'),title:'关于合成资料的通知',issuer,body,branding:true,
   noticeLogos:{left:'north',right:'key'}}
 }),{body,issuer});
 await p.setInputFiles('#presetFile',{name:'旧版合成样表.模板.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(old))});
 await p.waitForFunction(text=>projectUI.kind==='对外通知'&&projectUI.get().body===text,body);
 assert.equal(await p.inputValue('#docIssuer'),issuer);
 assert.equal(await p.locator('#sheets img[src]').count(),0);
 if(!await p.locator('#noticeBrand').evaluate(el=>el.open))await p.click('#noticeBrand summary');
 for(const side of ['left','right'])assert.equal(await p.inputValue('#logo-'+side),'none');
 await word(p,body);

 stage='custom image, saved draft and reopened export';
 const image=await p.evaluate(()=>{
  const c=document.createElement('canvas');c.width=120;c.height=60;
  const ctx=c.getContext('2d');ctx.fillStyle='#25517a';ctx.fillRect(10,10,100,40);
  return c.toDataURL().split(',')[1];
 });
 const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('#upload-right')]);
 await picker.setFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
 await p.waitForSelector('#sheets img.noticeMark');
 const logo=await p.evaluate(()=>projectUI.get().noticeLogos.right.url);
 assert.match(logo,/^data:image\/png;base64,/);
 const saved=await download(p,'#save');
 assert.equal(JSON.parse(saved.buffer).noticeLogos.right.url,logo);
 await p.click('#logoReset');await p.fill('#docBody','修改后再打开原稿');
 await p.waitForSelector('#sheets img.noticeMark',{state:'detached'});
 await p.setInputFiles('#load',{...saved,mimeType:'application/json'});
 await p.waitForSelector('#sheets img.noticeMark');
 assert.equal(await p.locator('#sheets img.noticeMark').first().getAttribute('src'),logo);
 assert.equal(await p.inputValue('#docBody'),body);assert.equal(await p.inputValue('#docIssuer'),issuer);
 await word(p,body,logo);

 stage='ledger filter and exact original';
 const rows=await p.evaluate(()=>filing.summary());
 assert.equal(rows.length,3);
 assert(rows.every(r=>r.mode==='generated'&&!r.sent&&!r.project));
 assert.equal(rows.filter(r=>r.kind==='对外通知'&&r.issuer===issuer).length,2);
 await p.click('#filingButton');await p.waitForSelector('.archiveRow');
 await p.fill('#archiveSearch','合成发函单位');
 await p.waitForFunction(()=>document.querySelectorAll('.archiveRow').length===1&&
  document.querySelector('.archiveRow strong').textContent.includes('关于合成资料的函'));
 assert((await download(p,'#archiveOriginal')).buffer.equals(first),'ledger returned a changed document');
 await p.click('#archiveClose');
}

(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'chrome',headless:true});
 try{
  const p=await launchPage(browser);
  try{await exercise(p)}catch(e){
   console.error('Editor status:',await p.evaluate(()=>['state','report','flash'].map(id=>document.getElementById(id)?.textContent)));
   throw e;
  }
  await p.close();
  stage='Mac workspace without peer bridge';
  const mac=await launchPage(browser,true);
  await mac.evaluate(()=>macWorkspace('template','会议纪要'));
  await mac.waitForFunction(()=>window.storeMessages.some(m=>m.kind==='会议纪要'));
  await proof(mac,true);
  await mac.close();
  assert.deepEqual(errors,[]);
  console.log('Offline store editor, draft, notice PNG, DOCX, ledger and simulated Mac controls passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(stage,e,errors);process.exitCode=1});
