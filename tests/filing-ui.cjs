'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url'),hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'dispatch-'));
 const browser=await chromium.launch({channel:process.argv[3]||'chrome',headless:true});
 try{
  const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1440,height:900}});
  const p=await context.newPage(),errors=[];
  p.setDefaultTimeout(9000);
  p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.on('dialog',d=>d.accept());
  const shot=async id=>{
   if(process.env.NOTICE_PROOF)await p.screenshot({path:path.join(process.env.NOTICE_PROOF,'ledger-'+id+'.png')});
  };
  const datafile=pathToFileURL(path.resolve(process.argv[2])).href;
  await p.goto(datafile);await p.waitForSelector('.paper');await p.evaluate(()=>document.fonts.ready);
  const workerCheck=await p.evaluate(async()=>{
   const real=window.Worker;let starts=0;
   window.Worker=class extends real{constructor(...args){super(...args);starts++}};
   try{
    const one=new Uint8Array(1024*1024).fill(59);
    const first=await filing.digest(new Blob([one.subarray(0,65)]));
    const before=starts;
    const big=new Blob([...Array(17).fill(one),one.subarray(0,65)]);
    Object.defineProperty(big,'arrayBuffer',{value(){throw Error('whole-file read')}});
    const second=await filing.digest(big);
    return {first,second,before,starts};
   }finally{window.Worker=real}
  });
  assert.deepEqual(workerCheck,{first:hash(Buffer.alloc(65,59)),second:hash(Buffer.alloc(17*1024*1024+65,59)),before:0,starts:1});
  assert.equal(await p.evaluate(()=>!!filing.database),false,'startup should not touch the archive');
  await p.fill('#subject','关于示例项目进度的函');await p.fill('#seq','8');
  await p.fill('#body','请协助核对进度。');
  await p.evaluate(()=>{$('embed').checked=false});
  async function output(button,name){
   const req=p.waitForEvent('download');await p.click(button);const out=await req;
   const dest=path.join(dir,name);await out.saveAs(dest);await p.evaluate(()=>filing.flush().then(()=>1));
   return hash(await fs.readFile(dest));
  }
  const digest1=await output('#export','1.docx');
  await p.fill('#body','请协助核对进度及交付时间。');
  const digest2=await output('#export','2.docx');assert.notEqual(digest1,digest2);
  await p.fill('#body','请协助核对进度及后续安排。');
  await output('#export','3.docx');
  const list=()=>p.evaluate(async()=>{await filing.flush();return filing.summary()});
  const rows=await list();
  assert.equal(rows.length,3);assert(rows.every(t=>t.family===rows[0].family&&t.mode==='generated'&&!t.sent));
  assert.deepEqual(rows.map(x=>x.version),[3,2,1]);assert.equal(rows[1].sha,digest2);
  await p.click('#filingButton');await p.waitForSelector('#archiveVersion');
  const beforeCompare=await p.inputValue('#body');
  await p.click('#archiveCompare summary');await p.selectOption('#archiveCompareWith',rows[2].id);
  await p.click('#archiveCompareRun');
  await p.waitForFunction(()=>$('archiveCompareResult').textContent.includes('正文'));
  const differences=await p.innerText('#archiveCompareResult');
  assert.match(differences,/请协助核对进度。/);assert.match(differences,/后续安排/);
  assert.doesNotMatch(differences,/base64|仅日期字段变化/);
  assert.equal(await p.inputValue('#body'),beforeCompare);
  assert.deepEqual(await list(),rows);
  assert.deepEqual(await p.evaluate(async id=>(await filing.history(id)).length,rows[0].id),1);
  await p.selectOption('#archiveVersion',rows[1].id);
  assert.equal(await output('#archiveOriginal','same.docx'),digest2);
  await p.click('#archiveAction');await p.fill('#archive-actor','甲');
  await p.fill('#archive-recipient','实际接收人乙');
  await p.fill('#archive-channel','企业微信');await p.fill('#archive-proof','回执示例');
  await p.click('#archiveConfirm');
  await p.waitForFunction(()=>document.querySelector('.archiveRow[aria-current=true] em')?.textContent==='已发出');
  let versions=await list();
  assert.equal(versions.length,3);assert(versions[1].sent&&!versions[0].sent&&!versions[2].sent);
  await shot('letter');
  // Synthetic authenticated migration. Inspect-only must be side-effect-free.
  await p.click('#archiveBackup');
  await p.fill('#packPass','synthetic-fixture-2026');await p.fill('#packAgain','synthetic-fixture-2026');
  const savePack=p.waitForEvent('download');await p.click('#packSave');
  const packed=await savePack;
  const packFile=path.join(dir,'three.letterpack');await packed.saveAs(packFile);
  const bytes=await fs.readFile(packFile);
  assert.equal(bytes.subarray(0,8).toString(),'LA-ENC1\n');
  assert.ok(!bytes.includes(Buffer.from('测试'))&&!bytes.includes(Buffer.from('示例项目')));
  await p.fill('#packPass','incorrect-key');await p.setInputFiles('#packFile',packFile);
  await p.waitForFunction(()=>$('packInfo').textContent.includes('口令不符'));
  await p.fill('#packPass','synthetic-fixture-2026');await p.setInputFiles('#packFile',packFile);
  await p.waitForFunction(()=>$('packInfo').textContent.includes('重复 3'));
  assert.equal(await p.isVisible('#packRestore'),false);
  await shot('backup');await p.click('#packBack');
  assert.equal((await list()).length,3);
  const isolated=await browser.newContext({offline:true});
  const q=await isolated.newPage();
  q.on('pageerror',e=>errors.push(e.message));
  q.on('dialog',d=>d.accept());
  await q.goto(datafile);await q.waitForSelector('.paper');
  await q.click('#filingButton');await q.click('#archiveBackup');
  await q.fill('#packPass','synthetic-fixture-2026');await q.setInputFiles('#packFile',packFile);
  await q.waitForSelector('#packRestore');
  assert.equal(await q.evaluate(async()=>(await filing.summary()).length),0);
  await q.click('#packRestore');await q.waitForFunction(()=>$('packInfo').textContent.includes('已恢复'));
  await q.evaluate(async id=>{
   const r=await filing.read('rows',id),all=await filing.summary();
   if(!r.sent||r.events!==1||all.length!==3||all.filter(x=>x.sent).length!==1)throw Error('event replay');
   if((await filing.draft(r)).body!=='请协助核对进度及交付时间。')throw Error('missing draft');
   const one=(await archivePack.pack([id])).file;
   const wrong=new Uint8Array(await one.arrayBuffer());wrong[wrong.length-1]^=1;
   const reject=async(p,label)=>{try{await p}catch(_){return}throw Error(label)};
   await reject(archivePack.parse(new Blob([wrong])),'tampered payload');
   await reject(archivePack.parse(one.slice(0,-1)),'truncated file');
   // Forge a correct digest over an invalid status field. The importer
   // must still revalidate all original facts and event prerequisites.
   const n=new DataView(await one.slice(0,12).arrayBuffer()).getUint32(8,true);
   const manifest=JSON.parse(await one.slice(76,76+n).text());
   // A second record can reference the same bytes with a valid SHA-256,
   // but it cannot claim a different original recipient for that snapshot.
   const copy=structuredClone(manifest.histories[0][0]);
   copy.item=copy.original.id='b'.repeat(32);
   copy.original.recipient='合成错配收文单位';
   manifest.histories.push([copy]);
   const mismatch=new Blob([JSON.stringify(manifest)]),size=new Uint8Array(4);
   new DataView(size.buffer).setUint32(0,mismatch.size,true);
   await reject(archivePack.parse(new Blob([one.slice(0,8),size,await filing.digest(mismatch),mismatch,one.slice(76+n)])),'wrong recipient for shared snapshot');
   manifest.histories.pop();
   manifest.histories[0][0].original.closed='2020-12-01T11:57';
   const index=new Blob([JSON.stringify(manifest)]);
   const len=new Uint8Array(4);new DataView(len.buffer).setUint32(0,index.size,true);
   await reject(archivePack.parse(new Blob([one.slice(0,8),len,await filing.digest(index),index,one.slice(76+n)])),'forged event');
   const staged=await archivePack.parse(one);
   const memo=note=>({action:'memo',actor:'经办',note,when:dispatchRules.local()});
   const after=await filing.append(id,memo('first'),1);
   await reject(staged.restore(),'stale post-preview transaction');
   if((await archivePack.parse(one)).preview.newer!==1)throw Error('regression');
   const longer=(await archivePack.pack([id])).file;
   async function rollbackFixture(){
    await filing.transaction(['rows','log'],s=>{s('rows').put(r);s('log').delete([id,2])},'readwrite');
   }
   await rollbackFixture();
   const newer=await archivePack.parse(longer);
   if(newer.preview.extended!==1||(await newer.restore()).extended!==1||(await filing.history(id)).length!==3)throw Error('prefix merge');
   await rollbackFixture();await filing.append(id,memo('branch'),1);
   const conflict=await archivePack.parse(longer);
   if(conflict.preview.conflicts.length!==1)throw Error('conflict skipped');
   await conflict.restore();
   if((await filing.history(id))[2].event.note!=='branch')throw Error('branch overwritten');
   await filing.transaction(['payload'],s=>s('payload').put(new Blob(['corrupt']),r.sha),'readwrite');
   const repair=await archivePack.parse(one);
   if(repair.preview.repair!==1||(await repair.restore()).repair!==1)throw Error('immutable repair');
   await filing.checked(r.sha);
   const draft=new File([JSON.stringify(await filing.draft(r))],'文稿.json');
   const file=new File([await filing.checked(r.sha)],'输出.docx');
   const meta={schema:1,key:'2025-01-01 15-04-20 12345678-1234-4012-a456-123456789ABC',status:'saved',format:'docx',
    bytes:file.size,sha256:r.sha,draftHash:await filing.digest(draft),meta:dispatchRules.extract(await filing.draft(r))};
   const winFiles=[file,draft,new File([JSON.stringify(meta)],'登记.json')];
   const incoming=await archivePack.windows(winFiles);
   if(incoming.preview.added!==1||(await incoming.restore()).added!==1)throw Error('windows record migration');
   if((await archivePack.windows(winFiles)).preview.duplicate!==1)throw Error('windows idempotence');
   await reject(archivePack.windows(winFiles.slice(1)),'incomplete folder');
  },rows[1].id);
  await q.click('#packBack');await q.click('#archiveClose');
  // Templates and revisions are self-contained Word files. In older
  // builds a single filled template prevented exporting the entire ledger.
  await q.evaluate(async id=>{
   const ref=await filing.read('rows',id),file=await filing.checked(ref.sha),name='示例-填报件.docx';
   const entry=filing.prepare(null,{publicKind:'整改告知书'},name,'Word 填报件');
   filing.capture(file,name,'',entry);await filing.flush();
   const row=(await filing.summary()).find(r=>r.output==='Word 填报件');
   if(!row||row.draft||row.photos.length||row.sha!==ref.sha)throw Error('filled Word registration');
   const full=await archivePack.pack(null,'filled-docx-2026');
   const plan=await archivePack.parse(full.file,'filled-docx-2026');
   if(plan.preview.duplicate!==full.count)throw Error('mixed ledger backup');
   const delta=await archivePack.manifest(row.id);
   await filing.transaction(['rows','log'],s=>{
    s('rows').delete(row.id);s('log').delete([row.id,0]);
   },'readwrite');
   const cloud=await archivePack.parse(delta.file,'',undefined,async()=>file);
   if(cloud.preview.added!==1||(await cloud.restore()).added!==1)throw Error('filled Word sync');
   const restored=await filing.read('rows',row.id);
   if(!dispatchRules.isRect(restored)||!dispatchRules.isWordCopy(restored)||restored.sent||restored.sha!==ref.sha)
    throw Error('filled Word restore');
   if((await archivePack.parse(full.file,'filled-docx-2026')).preview.duplicate!==full.count)
    throw Error('restored entry not idempotent');
  },rows[1].id);
  // Desktop references detached PNGs. Windows stores custom notice logos
  // inside its draft. Both representations must survive a subsequent backup.
  await q.evaluate(async()=>{
   const canvas=document.createElement('canvas');canvas.width=80;canvas.height=40;
   canvas.getContext('2d').fillRect(0,0,80,40);
   const url=canvas.toDataURL('image/png'),logo={url,w:80,h:40};
   const d={...projectDocs.blank('公告'),title:'页眉迁移示例',body:'合成公告',issuer:'示例机构',
    noticeLogos:{left:logo,right:{...logo}},embed:false};
   const {m}=projectDocs.prepare(d);
   const file=new File([await docx(m)],'输出.docx');
   const row=filing.prepare(d,m,file.name,'Word');
   filing.capture(file,file.name,'',row);await filing.flush();
   const saved=(await filing.summary()).find(r=>r.family===row.family);
   if(!saved||saved.photos.length!==2||saved.photos[0]!==saved.photos[1])throw Error('missing shared notice logo');
   // Same length and same key, wrong bytes. A second complete export must
   // heal the shared objects without changing either registration history.
   await filing.transaction(['payload'],s=>{
    s('payload').put(new Blob(['bad draft']),saved.draft);
    s('payload').put(new Blob([new Uint8Array(file.size)],{type:file.type}),saved.sha);
    s('payload').put(new Blob(['bad photo'],{type:'image/png'}),saved.photos[0]);
   },'readwrite');
   filing.capture(file,file.name,'',row);await filing.flush();
   if(filing.failures.size)throw Error('repeated export');
   const versions=(await filing.summary()).filter(r=>r.family===row.family);
   if(versions.length!==2||versions.some(r=>r.events||r.sent))throw Error('damaged payload history changed');
   for(const v of versions){
    if((await filing.draft(v)).noticeLogos.left.url!==url)throw Error('corrupt logo reused');
    await filing.checked(v.sha);
   }
   const pack=await archivePack.pack([saved.id]);
   const read=filing.url;
   let expanded=0;
   try{
    filing.url=blob=>{expanded++;return read(blob)};
    if((await archivePack.parse(pack.file)).preview.duplicate!==pack.count||expanded!==1)throw Error('notice logo backup');
   }finally{filing.url=read}
   const portable=await archivePack.manifest(saved.id);
   if((await archivePack.parse(portable.file,'',undefined,async()=>{throw Error('unexpected fetch')})).preview.duplicate!==1)
    throw Error('notice sync');
   async function windows(data){
    const draft=new File([JSON.stringify(data)],'文稿.json');
    const meta={schema:1,key:'2025-01-01 15-04-20 12345678-1234-4012-a456-123456789ABD',status:'saved',format:'docx',
     bytes:file.size,sha256:saved.sha,draftHash:await filing.digest(draft),meta:dispatchRules.extract(d,m)};
    return archivePack.windows([file,draft,new File([JSON.stringify(meta)],'登记.json')]);
   }
   let rejected=false;
   try{await windows({...d,noticeLogos:{left:{...logo,w:81},right:'none'}})}catch(_){rejected=true}
   if(!rejected)throw Error('accepted mismatched logo dimensions');
   const plan=await windows(d);
   if((await plan.restore()).added!==1)throw Error('notice migration');
   const migrated=await filing.read('rows',plan.keys[0][0]);
   if((await filing.draft(migrated)).noticeLogos.left.url!==url)throw Error('notice logo lost');
   const again=await archivePack.pack([migrated.id]);
   if((await archivePack.parse(again.file)).preview.duplicate!==1)throw Error('Windows logo backup');
  });
  // An old registration can omit the project. Never backfill it from another
  // registration, or let the omission hide a later cross-project mismatch.
  await q.evaluate(async()=>{
   const d=projectDocs.blank('整改通知书');d.rect.room='2栋-1层101室';
   const r=await filing.message('合成留档',d)(),file=(await archivePack.pack([r.id])).file;
   const n=new DataView(await file.slice(8,12).arrayBuffer()).getUint32(0,true);
   const index=JSON.parse(await file.slice(76,76+n).text());
   function original(letter,project){
    const copy=structuredClone(index.histories[0][0]);
    copy.item=copy.original.id=copy.original.family=letter.repeat(32);
    if(project===undefined)delete copy.original.project;else copy.original.project=project;
    return [copy];
   }
   async function parse(...histories){
    const body=new Blob([JSON.stringify({...index,histories})]),size=new Uint8Array(4);
    new DataView(size.buffer).setUint32(0,body.size,true);
    return archivePack.parse(new Blob([file.slice(0,8),size,await filing.digest(body),body,file.slice(76+n)]));
   }
   const legacy=original('c'),a=original('d','甲工程'),b=original('e','乙工程');
   const plan=await parse(legacy),id=legacy[0].item;
   if((await plan.restore()).added!==1)throw Error('legacy registration lost');
   const saved=await filing.read('rows',id),first=(await filing.history(id))[0].original;
   if('project' in saved||'project' in first||(await parse(legacy)).preview.duplicate!==1)
    throw Error('missing project was not preserved');
   async function reject(p,pattern){
    try{await p}catch(e){if(pattern.test(e.message))return;throw e}
    throw Error('accepted conflicting archive');
   }
   await reject(parse(original('f',null)),/备份格式/);
   await reject(parse(legacy,a,b),/首次归档项目不符/);
   await reject(parse(b,a),/首次归档项目不符/);
   if(await filing.read('rows',a[0].item)||await filing.read('rows',b[0].item))throw Error('partial restore');
  });
  // All clipboard paths use synthetic messages and a stubbed system clipboard.
  await q.evaluate(async()=>{
   const known=new Set((await filing.summary()).map(r=>r.id));
   const open=d=>{if(!projectUI.choose(d.kind,d,true))throw Error('open '+d.kind)};
   const clipboard=writeText=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:writeText?{writeText}:undefined});
   const selected=()=>{const el=document.activeElement;return el.value.slice(el.selectionStart,el.selectionEnd)};
   async function check(kind,text){
    await filing.flush();
    const added=(await filing.summary()).filter(r=>!known.has(r.id));
    if(added.length!==(kind?1:0)||filing.pending||filing.failures.size)throw Error('unexpected copy count '+added.length+' for '+kind);
    if(!kind)return;
    const [r]=added;known.add(r.id);
    if(r.kind!==kind||r.mode!=='copied'||r.sent||r.events||r.output!=='文字'||(await (await filing.checked(r.sha)).text())!==text)throw Error('copy evidence '+kind);
    return filing.draft(r);
   }
   const rect=projectDocs.blank(rectification.kind),text='  提醒第一行\n第二行　 ';
   Object.assign(rect.rect,{caseName:rectification.cases[0].label,message:text});
   open(rect);
   let release,writes=0,legacy=0,output;
   const gate=new Promise(done=>{release=done});
   clipboard(value=>{writes++;output=value;return gate});
   document.execCommand=cmd=>{legacy++;output=selected();return cmd==='copy'};
   const first=$('rectCopy').onclick(),again=$('rectCopy').onclick();
   if(writes!==1||output!==text||filing.pending!==1)throw Error('repeated or trimmed clipboard request');
   $('rectScript').value='修改后';$('rectScript').dispatchEvent(new Event('input',{bubbles:true}));
   open(projectDocs.blank(workForms.ticket));
   release();await Promise.all([first,again]);
   if((await check(rect.kind,text)).rect.message!==text||legacy)throw Error('changed copy snapshot');
   let reject;
   clipboard(()=>new Promise((_,fail)=>{reject=fail}));
   const stale=$('wfCopy').onclick();
   open(rect);reject(Error('denied'));await stale;await check();
   const covered=$('rectCopy').onclick();
   filing.reset();reject(Error('denied'));await covered;await check();
   if(legacy||$('rectScript').value!==text)throw Error('stale fallback touched current draft');
   clipboard();await $('rectCopy').onclick();
   if(legacy!==1||output!==text)throw Error('legacy whitespace');
   await check(rect.kind,text);
   clipboard(async()=>{throw Error('denied')});
   const notice=projectDocs.blank(workForms.resident.water);
   open(notice);await $('wfCopy').onclick();
   if(legacy!==2||$('wfChat').open||output!==workForms.resident.message(notice.kind,notice.sheet))throw Error('notice fallback');
   await check(notice.kind,output);
   document.execCommand=()=>false;
   await $('wfCopy').onclick();await check();
   if(!$('wfChat').open||selected()!==output)throw Error('manual notice selection');
   const plan=projectDocs.blank(projectDocs.team.plan);
   plan.title='12月15日｜示例人员分工';plan.body='1. 甲：核对记录\n17:40汇总：汇报进度';
   open(plan);await $('teamCopy').onclick();await $('teamCopy').onclick();await check();
   if(document.querySelectorAll('#teamParts textarea[readonly]').length!==1||!selected().includes('核对记录'))throw Error('manual team selection');
   output=selected();clipboard(async value=>{if(value!==output)throw Error('team message changed')});
   await $('teamCopy').onclick();await check(plan.kind,output);
   if(!$('teamText').hidden)throw Error('stale team fallback');
   clipboard(async value=>{output=value});
   const daily=projectDocs.blank(dailyReport.kind);
   Object.assign(daily.daily,{project:'示例小区',month:'12',day:'15',total:'7',closed:'2'});
   open(daily);await $('dailyCopyEnd').onclick();
   const report=await check(daily.kind,output);
   if(output!==dailyReport.plain(report.daily)||report.daily.open!=='5')throw Error('daily copy snapshot');
   const ticket=projectDocs.blank(workForms.ticket);ticket.sheet.subject='核对供水记录';
   open(ticket);await $('wfCopy').onclick();
   const stored=await check(ticket.kind,output);
   if(output!==workForms.ticketText(stored.sheet).map(x=>x[1]).join('\n')||!output.includes(ticket.sheet.subject))throw Error('ticket copy snapshot');
  });
  // Closing right after a copy must not lose the still-queued IndexedDB
  // write. Rebuilding the recovery buttons must never duplicate a retry.
  await q.evaluate(async()=>{
   const before=(await filing.summary()).length,original=crypto.subtle.digest;
   const draft=projectDocs.blank(workForms.ticket);
   try{
    crypto.subtle.digest=async()=>{throw Error('simulated digest interruption')};
    const queued=filing.message('存档重试示例',draft)();
    if(filing.pending!==1)throw Error('invisible queued write');
    const closing=new Event('beforeunload',{cancelable:true});
    window.dispatchEvent(closing);
    if(!closing.defaultPrevented)throw Error('can close during a queued archive write');
    await queued.catch(()=>{});await filing.flush();
    if(filing.pending||filing.failures.size!==1)throw Error('recovery unavailable');
   }finally{crypto.subtle.digest=original}
   const [id]=filing.failures.keys();
   const first=filing.retry(id),again=filing.retry(id);
   if(first!==again||filing.pending!==1)throw Error('repeated retry');
   await first;await filing.flush();await filing.retry(id);
   if(filing.pending||filing.failures.size||(await filing.summary()).length!==before+1)throw Error('spurious failure after retry');
   const blob=new Blob(['example']),name='取消.docx',entry=filing.prepare(draft,{},name,'Word');
   window.webkit={messageHandlers:{fileStream:{postMessage:async()=>({cancelled:true})}}};
   if(await download(blob,name,'',entry))throw Error('cancelled stream');
   await filing.flush();
   if(filing.pending||(await filing.summary()).length!==before+1)throw Error('cancelled stream archived');
   const failure=new Promise(resolve=>{
    window.webkit={messageHandlers:{saveFile:{postMessage(){resolve();throw Error('bridge disconnected')}}}};
    download(blob,name,'',entry);
   });
   await failure;await filing.flush();delete window.webkit;
   if(filing.pending||(await filing.summary()).length!==before+1)throw Error('lost callback blocked exit');
  });
  await isolated.close();
  assert.equal(await p.evaluate(async id=>(await filing.draft(await filing.read('rows',id))).body,rows[1].id),'请协助核对进度及交付时间。');
  await p.click('#archiveEdit');
  await p.waitForSelector('#dispatchDialog',{state:'hidden'});
  assert.equal(await p.inputValue('#body'),'请协助核对进度及交付时间。');
  const [resumed,changedRecipient]=await p.evaluate(()=>{
   const d=getDraft(),other={...d,to:'实际接收人乙'};
   return [filing.prepare(d,model(),'重出.docx','Word').family,
    filing.prepare(other,letterTools.letterModel(other),'新对象.docx','Word').family];
  });
  assert.equal(resumed,rows[1].family);assert.notEqual(changedRecipient,rows[1].family);
  await p.reload();await p.waitForSelector('.paper');assert.equal((await list()).length,3);
  await p.evaluate(async()=>{
   const sample='A'.repeat(2048)+'B'.repeat(2048)+'C';
   const d=getDraft(),file=new Blob([sample]),name='核验.docx';
   window.webkit={messageHandlers:{saveFile:{postMessage:()=>{}}}};
   const p=filing.prepare(d,model(),name,'Word');
   const id=filing.capture(file,name,'',p);
   if(!id||filing.pending!==1)throw Error('request');
   wordSession.saved(id,false);await filing.flush();
   if((await filing.summary()).length!==3)throw Error('cancel recorded');
   const next=filing.capture(file,name,'',p);
   const chunks=[];
   const stream={postMessage:async v=>{
    if(v.op==='begin')return {id:'file',chunk:2048};
    if(v.op==='part'){
     if(v.index!==chunks.length||v.id!=='file')throw Error('chunk order');
     chunks.push(atob(v.data));return chunks.join('').length;
    }
    if(v.op==='commit')return {name:'重新命名.docx',sha:await filing.digest(file)};
   }};
   await saveInChunks(stream,file,name,next);await filing.flush();
   const row=(await filing.summary())[0];
   if(row.mode!=='saved'||row.name!=='重新命名.docx'||(await (await filing.checked(row.sha)).text())!==sample||chunks.length!==3||chunks.join('')!==sample)throw Error('save result');
   const failed=filing.capture(file,name,'',p);
   const steps=[];
   await saveInChunks({postMessage:async v=>{steps.push(v.op);return v.op==='begin'?{id:'f',chunk:2048}:0}},file,name,failed);
   if(filing.pending||steps.join()!=='begin,part,cancel')throw Error('unreleased failed request');
   const msg=filing.message('通知正文',d);
   if(msg()!==msg())throw Error('one clipboard action created multiple receipts');
   await msg();
   if((await filing.summary())[0].mode!=='copied')throw Error('copy status');
   filing.beginPDF(d,model());
   if(!filing.printing||filing.printChanged)throw Error('PDF revision start');
   revision++;
   if(!filing.printChanged||await beginPDF(true)!==0)throw Error('PDF mixed revisions');
   filing.finishPDF(false);
   if(filing.printing)throw Error('still printing after cancel');
   filing.beginPDF(d,model());filing.pdfData(btoa('%PDF'),0);filing.pdfData(btoa('-end'),1);
   filing.finishPDF(true,'保存.pdf',8);await filing.flush();
   const pdf=(await filing.summary())[0];
   if(pdf.output!=='PDF'||pdf.bytes!==8||(await (await filing.checked(pdf.sha)).text())!=='%PDF-end')throw Error('PDF archive');
   delete window.webkit;
   d.blocks=[{kind:'photo',caption:'演示',trade:'',drawing:'',place:'',problem:'',advice:'',pics:[{url:logo,w:247,h:71},{url:logo,w:247,h:71}]}];
   const original=crypto.subtle.digest;
   let hashes=0;
   crypto.subtle.digest=function(...args){hashes++;return original.apply(this,args)};
   try{
    const copied=await filing.message('演示群消息',d)();
    if(copied.photos.length!==2||copied.photos[0]!==copied.photos[1])throw Error('duplicate image');
    if(hashes!==3)throw Error('expected only message, draft and one photo digest, got '+hashes);
    hashes=0;
    const restored=(await filing.draft(copied)).blocks[0].pics;
    if(hashes!==2||restored.length!==2||restored.some(p=>p.url!==logo))throw Error('lost or reread image');
   }finally{crypto.subtle.digest=original}
  });
  assert.equal((await list()).length,7);
  await p.click('#filingButton');await p.click('[data-scope="rect"]');await p.click('#archiveManual');
  await p.fill('#archive-title','装修整改通知书');await p.fill('#archive-project','示例花园');await p.fill('#archive-room','2-901');
  await p.fill('#archive-recipient','示例收件人');await p.fill('#archive-requirement','按现场记录回查。');
  await p.click('#archiveConfirm');await p.waitForSelector('#archiveAction');
  await p.click('#archiveAction');await p.fill('#archive-channel','当面');await p.fill('#archive-actor','经办甲');
  await p.fill('#archive-proof','签收记录样例');await p.fill('#archive-due','2020-01-01');await p.click('#archiveConfirm');
  await p.waitForFunction(()=>document.querySelector('.archiveDetail')?.textContent.includes('当面'));
  await p.waitForFunction(()=>document.querySelector('.archiveRow[aria-current=true] em')?.textContent.includes('已发出'));
  const id=(await list())[0].id;
  await p.evaluate(async id=>{
   const details={when:dispatchRules.local(),proof:'复查记录样例',actor:'经办乙'};
   const writes=[0,1].map(()=>filing.append(id,{...details,action:'received'},1));
   if(filing.pending!==2)throw Error('follow-up writes invisible at exit');
   const race=await Promise.allSettled(writes);
   if(filing.pending)throw Error('failed follow-up blocked exit');
   if(race.filter(v=>v.status==='fulfilled').length!==1)throw Error('lost concurrent append');
   await filing.append(id,{...details,action:'inspect'},2);
   await filing.append(id,{...details,action:'failed'},3);
   await filing.append(id,{...details,action:'rework'},4);
   const timeline=await filing.history(id);
   const chain=timeline.map(x=>x.event?.action||x.original.mode).join(',');
   if(chain!=='manual,dispatch,received,inspect,failed,rework'||timeline.some((x,i)=>x.step!==i))
    throw Error('lost history '+chain);
  },id);
  await p.click('[data-scope="rect"]');
  await p.fill('#archiveRoom','2栋901');await p.waitForSelector('.archiveRow');
  await p.waitForFunction(()=>document.querySelector('.archiveRow em')?.textContent.includes('返修中'));
  await p.evaluate(()=>document.documentElement.dataset.theme='dark');
  await shot('rect');
  await p.fill('#archiveProject','示例花园');await p.click('#archiveBackup');
  assert.equal(await p.inputValue('#packScope'),'filtered');
  assert.match(await p.locator('#packScope option:checked').textContent(),/示例花园/);
  await p.click('#packBack');
  await p.setViewportSize({width:930,height:660});await shot('compact');
  await p.click('[data-scope="today"]');
  assert.equal(await p.inputValue('#archiveBy'),'due');
  assert.equal(await p.inputValue('#archiveProject'),'示例花园');await p.fill('#archiveRoom','2栋901');
  await p.fill('#archiveSender','经办甲');await p.selectOption('#archiveState','有签收记录');
  await p.click('[data-period="late"]');
  assert.equal(await p.locator('.archiveRow').count(),1);
  assert.equal(await p.locator('.archiveRow time').textContent(),'2020-01-01');
  assert.equal(await p.locator('#archiveReceipt').count(),0);
  await shot('follow');
  await p.click('#archiveAction');
  assert.equal(await p.locator('#archive-action option[value="close"]').count(),0);
  await p.selectOption('#archive-action','passed');await p.fill('#archive-proof','复验单');await p.fill('#archive-actor','甲');await p.click('#archiveConfirm');
  await p.waitForFunction(()=>document.querySelector('.archiveRow em')?.textContent.includes('复查通过'));
  assert.equal(await p.inputValue('#archiveSender'),'经办甲');
  assert.equal(await p.inputValue('#archiveRoom'),'2栋901');
  assert.equal(await p.locator('[data-period="late"]').getAttribute('aria-pressed'),'true');
  await p.click('#archiveAction');assert.equal(await p.inputValue('#archive-action'),'close');
  await p.fill('#archive-proof','销项依据');await p.fill('#archive-actor','乙');await p.click('#archiveConfirm');
  await p.waitForSelector('.archiveRow',{state:'detached'});
  await p.click('[data-scope="rect"]');
  await p.waitForFunction(()=>document.querySelector('.archiveRow em')?.textContent.includes('已销项'));
  await p.click('#archiveClose');
  const logs=await p.evaluate(id=>filing.history(id),id);
  assert.deepEqual(logs.slice(-2).map(r=>r.event.action),['passed','close']);
  await p.evaluate(async id=>{
   const before=await filing.summary();
   const output=before.find(r=>r.sha);
   await filing.transaction(['payload'],s=>s('payload').put(new Blob(['wrong']),output.sha),'readwrite');
   let rejected=false;
   try{await filing.checked(output.sha)}catch(e){rejected=true}
   if(!rejected)throw Error('corrupt archive accepted');
   let failed=false;
   try{await filing.transaction(['rows'],s=>{s('rows').delete(id);throw Error('disk full')},'readwrite')}catch(e){failed=true}
   if(!failed||(await filing.summary()).length!==before.length)throw Error('transaction not rolled back');
  },id);
  // Missing deadlines use a documented correction, never an invented
  // reminder. Recording receipt still requires evidence and does not close it.
  const advisoryId=await p.evaluate(async()=>{
   const r=await filing.manual({kind:'整改告知书',title:'示例隐私标题',project:'示例小区',room:'3-1001'});
   await filing.append(r.id,{action:'dispatch',actor:'示例经办',recipient:'示例接收方',proof:'登记单',channel:'当面',when:dispatchRules.local()},0);
   await dispatchHub.open('today');return r.id;
  });
  await p.fill('#archiveProject','示例小区');await p.click('[data-period="missing"]');
  await p.click('#archiveDeadline');
  assert.equal(await p.inputValue('#archive-action'),'correct');
  await p.fill('#archive-actor','经办人');await p.fill('#archive-note','按示例原件补录');
  await p.fill('#archive-due','2020-01-02');await p.click('#archiveConfirm');
  await p.waitForSelector('.archiveRow',{state:'detached'});
  await p.click('[data-period="late"]');await p.click('#archiveReceipt');
  assert.equal(await p.inputValue('#archive-action'),'received');
  assert.equal(await p.locator('#archive-proof').evaluate(n=>n.required),true);
  await p.fill('#archive-actor','示例经办');await p.fill('#archive-proof','示例回执');await p.click('#archiveConfirm');
  await p.waitForFunction(()=>document.querySelector('.archiveRow em')?.textContent.includes('已签收'));
  const followDownload=p.waitForEvent('download');await p.click('#archiveExport');
  const result=await followDownload;
  assert.match(result.suggestedFilename(),/^跟进清单-.*\.csv$/);
  const followText=await fs.readFile(await result.path(),'utf8');
  assert.equal(followText.trim().split('\r\n').length,2);
  assert(followText.includes('已逾期')&&followText.includes('3-1001')&&followText.includes('已签收'));
  assert(!/示例隐私标题|示例经办|示例回执|示例接收方/.test(followText));
  await p.click('#archiveClose');
  assert.deepEqual(await p.evaluate(async id=>(await filing.history(id)).slice(1).map(x=>x.event.action),advisoryId),
   ['dispatch','correct','received']);
  assert.equal(await p.evaluate(async id=>(await archivePack.parse((await archivePack.pack([id])).file)).preview.duplicate,advisoryId),1);
  // The viewport has a hard row bound. Backup and CSV still operate on
  // the complete selection, even on a one-item final page.
  await p.evaluate(async()=>{
   const rows=Array.from({length:121},(_,i)=>({id:'page-'+i,family:i===120?'page-0':'page-'+i,version:i===120?1:2,
    mode:'manual',sent:'2026-07-16T10:00',kind:'工作联系函',title:'分页专用名称'+i,created:'2026-07-15T09:00',project:'示例项目',output:'补录'}));
   filing.summary=async()=>rows;
   await dispatchHub.open();
  });
  assert.equal(await p.locator('.archiveRow').count(),60);
  await p.selectOption('#archiveVersion','page-120');
  assert.equal(await p.locator('.archiveRow').count(),1);
  assert.equal(await p.locator('.archiveRow[aria-current=true]').getAttribute('data-id'),'page-120');
  const event=p.waitForEvent('download');await p.click('#archiveExport');
  const csv=await fs.readFile(await (await event).path(),'utf8');
  assert.equal(csv.trim().split('\r\n').length,122);
  await p.click('#archivePrev');assert.equal(await p.locator('.archiveRow').count(),60);
  await p.fill('#archiveSearch','分页专用名称120');
  assert.equal(await p.locator('.archiveRow').count(),1);
  await p.click('[data-scope="today"]');await p.click('[data-period="missing"]');
  await p.click('#archiveNext');assert.equal(await p.locator('.archiveRow').count(),60);
  const full=p.waitForEvent('download');await p.click('#archiveExport');
  const report=await fs.readFile(await (await full).path(),'utf8');
  assert.equal(report.trim().split('\r\n').length,122);
  assert(!report.includes('分页专用名称'));
  await p.click('#archiveClose');
  assert.deepEqual(errors,[]);
  console.log('3 versions, one exact sent file, native cancel, retry, PDF, copies, manual ledger, scoped status, conflict and rollback passed');
 }finally{await browser.close();await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
