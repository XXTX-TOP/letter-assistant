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
  await p.selectOption('#archiveVersion',rows[1].id);
  assert.equal(await output('#archiveOriginal','same.docx'),digest2);
  await p.click('#archiveAction');await p.fill('#archive-actor','甲');
  await p.fill('#archive-channel','企业微信');await p.fill('#archive-proof','回执示例');
  await p.click('#archiveConfirm');
  await p.waitForFunction(()=>document.querySelector('.archiveRow[aria-current=true] em')?.textContent==='已发出');
  let versions=await list();
  assert.equal(versions.length,3);assert(versions[1].sent&&!versions[0].sent&&!versions[2].sent);
  await shot('letter');
  assert.equal(await p.evaluate(async id=>(await filing.draft(await filing.read('rows',id))).body,rows[1].id),'请协助核对进度及交付时间。');
  await p.click('#archiveEdit');
  await p.waitForSelector('#dispatchDialog',{state:'hidden'});
  assert.equal(await p.inputValue('#body'),'请协助核对进度及交付时间。');
  await p.reload();await p.waitForSelector('.paper');assert.equal((await list()).length,3);
  await p.evaluate(async()=>{
   const d=getDraft(),file=new Blob(['example']),name='核验.docx';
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
    if(v.op==='part'){chunks.push(atob(v.data));return chunks.join('').length}
    if(v.op==='commit')return {name:'重新命名.docx',sha:await filing.digest(file)};
   }};
   await saveInChunks(stream,file,name,next);await filing.flush();
   const row=(await filing.summary())[0];
   if(row.mode!=='saved'||row.name!=='重新命名.docx'||(await (await filing.checked(row.sha)).text())!=='example')throw Error('save result');
   const failed=filing.capture(file,name,'',p);
   await saveInChunks({postMessage:async v=>v.op==='begin'?{id:'f',chunk:2048}:0},file,name,failed);
   if(filing.pending)throw Error('unreleased failed request');
   const msg=filing.message('通知正文',d);
   await msg();
   if((await filing.summary())[0].mode!=='copied')throw Error('copy status');
   filing.beginPDF(d,model());filing.finishPDF(false);
   filing.beginPDF(d,model());filing.pdfData(btoa('%PDF'),0);filing.pdfData(btoa('-end'),1);
   filing.finishPDF(true,'保存.pdf',8);await filing.flush();
   const pdf=(await filing.summary())[0];
   if(pdf.output!=='PDF'||pdf.bytes!==8||(await (await filing.checked(pdf.sha)).text())!=='%PDF-end')throw Error('PDF archive');
   delete window.webkit;
   d.blocks=[{kind:'photo',caption:'演示',trade:'',drawing:'',place:'',problem:'',advice:'',pics:[{url:logo,w:247,h:71},{url:logo,w:247,h:71}]}];
   const copied=await filing.message('演示群消息',d)();
   if(copied.photos.length!==2||copied.photos[0]!==copied.photos[1])throw Error('duplicate image');
   if((await filing.draft(copied)).blocks[0].pics[0].url!==logo)throw Error('lost image');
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
   const race=await Promise.allSettled([0,1].map(()=>filing.append(id,{...details,action:'received'},1)));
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
  await p.setViewportSize({width:930,height:660});await shot('compact');
  await p.click('#archiveAction');
  assert.equal(await p.locator('#archive-action option[value="close"]').count(),0);
  await p.selectOption('#archive-action','passed');await p.fill('#archive-proof','复验单');await p.fill('#archive-actor','甲');await p.click('#archiveConfirm');
  await p.waitForFunction(()=>document.querySelector('.archiveRow em')?.textContent.includes('复查通过'));
  await p.click('#archiveAction');assert.equal(await p.inputValue('#archive-action'),'close');
  await p.fill('#archive-proof','销项依据');await p.fill('#archive-actor','乙');await p.click('#archiveConfirm');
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
  assert.deepEqual(errors,[]);
  console.log('3 versions, one exact sent file, native cancel, retry, PDF, copies, manual ledger, scoped status, conflict and rollback passed');
 }finally{await browser.close();await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
