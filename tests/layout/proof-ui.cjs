'use strict';
require('../hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'chrome'});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1360,height:850},colorScheme:'dark'});
  p.setDefaultTimeout(10000);
  const errors=[];
  p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected HTTP request')});
  p.on('dialog',d=>d.accept());
  await p.goto(pathToFileURL(process.argv[2]).href);
  const snapshot=await p.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   restore({template:'november',subject:'关于服务时间的函',body:'一、现场核实\n请核对现场记录。\n请于当天反馈。',
    closing:'特此函达。',to:'示例单位',org:'示例物业服务有限公司',branch:'示例分公司',date:'2026-01-02',
    seq:'003',embed:false});
   render();
   const preview=proofSnapshot(model());
   const t=document.querySelector('#sheets .offices'),paper=t.closest('.paper'),scale=paper.getBoundingClientRect().width/preview.pages[0].width;
   if(Math.abs(t.getBoundingClientRect().width/scale-467.8)>1)throw Error('fixed office grid disagrees with exported Word');
   const issues=reviewLayout(model());
   if(issues.length)throw Error('November width '+JSON.stringify({issues,wide:paper.scrollWidth,w:paper.clientWidth,
    nodes:[...paper.children].map(n=>[n.className,n.scrollWidth,n.clientWidth])}));
   return preview;
  });
  assert.equal(snapshot.pages.length,1);
  assert.equal(snapshot.images,0,'letterhead is not an attachment');
  assert.equal(await p.evaluate(async()=>{
   const chunk=new Blob([new Uint8Array(1024*1024).fill(39), 'test-data']);
   const input=new Blob(['start',...Array(16).fill(chunk),'end']);
   const expected=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await input.arrayBuffer()))]
    .map(n=>n.toString(16).padStart(2,'0')).join('');
   const receipts=await Promise.all([filing.digest(input),filing.digest(input)]);
   return receipts.every(x=>x===expected);
  }),true,'composite blobs above 16 MiB have stable archive digests');
  assert.equal(snapshot.sign.at(-1),'2026年1月2日');
  const report={format:'letter-layout/v1',scope:'body',source:'Office.js',engine:'Microsoft Word',
   pageCount:1,pagination:'physical-pages',includesText:true,pages:[{number:1,text:snapshot.pages[0].body}]};
  const ui=async data=>{
   const file=p.waitForEvent('filechooser');await p.click('#proofJson');
   await (await file).setFiles({name:'proof.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
   await p.waitForFunction(()=>!proofCenter.busy);
   return p.textContent('#proofState');
  };
  await p.click('#layoutProofButton');
  assert(await p.isHidden('#proofWord')&&await p.isHidden('#proofWps')&&await p.isHidden('#proofPdf'));
  assert.match(await ui(report),/导入报告.*逐页文字相符/);
  assert(await p.isHidden('#proofSaves'));
  assert.match(await ui({...report,includesText:false}),/没有正文/);
  assert.equal(await p.locator('#proofResult details').count(),0);
  assert.match(await ui({...report,pages:[{number:1,text:report.pages[0].text.replace('关于服务时间','关于会议时间')}]}),/文字需复核/);
  assert.match(await p.textContent('#proofResult'),/首处差异/);
  assert.match(await ui({...report,pages:[{number:1,text:'<img onerror="test()">'}]}),/文字需复核/);
  assert.equal(await p.locator('#proofResult img').count(),0);
  await p.keyboard.press('Escape');assert(await p.isHidden('#layoutLab'));
  // Chromium has no Office. Use a constrained message stub and record the
  // generated package, a non-existing host has no authority outside the test.
  await p.evaluate(()=>{
   const sha=b=>filing.digest(b);
   let size,parts=[],engine;
   const token='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
   const pdf=new Blob(['%PDF-1.7\nsynthetic'],{type:'application/pdf'});
   window.fetch=async url=>{
    if(url==='letterfile://local/proof/'+token)return new Response(pdf);
    throw Error('unexpected fetch');
   };
   window.caseName='ok';window.commits=0;window.receipts=[];
   window.cancels=[];window.released=[];window.begins=0;
   window.webkit={messageHandlers:{layoutProof:{async postMessage(arg){
    if(arg.op==='begin'){
     window.begins++;
     if(window.caseName==='cancel')return {cancelled:true};
     size=arg.size;parts=[];engine=arg.engine;
     return {id:'proof-'+window.begins,chunk:65536,binary:false,progress:true};
    }
    if(arg.op==='part'){
     if(arg.index!==parts.length)throw Error('order');
     parts.push(Uint8Array.from(atob(arg.data),ch=>ch.charCodeAt(0)));
     return parts.reduce((n,u)=>n+u.byteLength,0);
    }
    if(arg.op==='release'){window.released.push(arg.id);return true}
    if(arg.op==='cancel'){window.cancels.push(arg.id);return true}
    if(arg.op==='progress')return {phase:'reading',done:1,total:2};
    if(arg.op!=='commit')throw Error('bad command');
    const doc=new Blob(parts);
    if(size!==doc.size)throw Error('length');
    window.commits++;
    const m=model(),original=proofSnapshot(m).pages[0];
    const sign=m.sign.join(''),text=layoutCheck.clean(original.text);
    const extra=window.caseName==='trial';const pages=extra?[text.slice(0,-sign.length),sign]:[text];
    if(extra)window.caseName='ok';
    const data={format:'letter-layout/v1',engine:engine==='word'?'Microsoft Word':'WPS',source:'local-pdf',
     inputSHA256:await sha(doc),pdfSHA256:await sha(pdf),pageCount:pages.length,includesText:true,version:'stub',
     pages:pages.map((x,i)=>{
      const footer='第 '+(i+1)+' 页 共 '+pages.length+' 页';
      const line=(text,y)=>({text,x:220,y,width:90,height:12,fonts:['FangSong_GB2312']});
      return {text:x+'\n'+footer,number:i+1,width:original.width,height:original.height,
       lines:[...((i===0)?[line('请核对现场记录。',320),line('请于当天反馈。',346)]:[]),
        ...(x.endsWith(sign)?m.sign.map((v,n)=>line(v,500+n*24)):[]),line(footer,800)]};
     })};
    if(window.caseName==='changed')$('body').value+='内容已变动。';
    if(window.caseName==='digest')data.pdfSHA256='0'.repeat(64);
    window.receipts.push([engine,size,data.inputSHA256]);
    if(window.caseName==='hold')await new Promise(done=>window.releaseOffice=done);
    return {report:JSON.stringify(data),token,viewID:'view-'+window.commits};
   }}}};
  });
  const run=async (name,button='proofWord')=>{
   await p.evaluate(v=>{window.caseName=v},name);
   await p.click('#'+button);
   await p.waitForFunction(()=>!proofCenter.busy);
   assert(await p.isHidden('#layoutLab'));
   await p.click('#layoutProofButton');
   return p.textContent('#proofState');
  };
  await p.click('#layoutProofButton');
  assert.equal(await p.evaluate(()=>window.begins),0,'opening the panel must not launch Office');
  assert.match(await run('ok'),/Microsoft Word.*逐页文字相符/);
  assert(await p.isVisible('#proofSaveDoc')&&await p.isVisible('#proofSavePdf'));
  assert.match(await run('digest','proofWps'),/报告不一致/);
  assert(await p.isHidden('#proofSavePdf'));
  assert.match(await run('cancel'),/已取消/);
  const original=await p.evaluate(()=>JSON.stringify(getDraft()));
  assert.match(await run('trial','proofWps'),/WPS.*分页需复核/);
  assert(await p.isVisible('#proofTrial'));
  if(process.env.NOTICE_PROOF)await p.screenshot({path:path.join(process.env.NOTICE_PROOF,'proof-ui-dark-synthetic.png')});
  assert.match(await run('ok','proofTrial'),/已试排 1 次.*逐页文字相符/);
  assert(await p.isHidden('#proofTrial'));
  const receipts=await p.evaluate(()=>window.receipts);
  assert.notEqual(receipts.at(-1)[2],receipts.at(-2)[2]);
  assert.equal(original,await p.evaluate(()=>JSON.stringify(getDraft())));
  // A delayed host can reply after an explicit cancellation or an edit.
  // Its completion cannot move focus or make a now-stale PDF saveable.
  const hold=async()=>{
   await p.evaluate(()=>{window.caseName='hold';window.releaseOffice=null});
   await p.click('#proofWord');
   await p.waitForFunction(()=>typeof window.releaseOffice==='function'&&$('layoutProofButton').textContent.includes('1/2'));
   assert(await p.isHidden('#layoutLab'));
   assert(await p.evaluate(()=>proofCenter.busy&&!proofCenter.active));
   return p.evaluate(()=>({upload:'proof-'+window.begins,view:'view-'+window.commits}));
  };
  const release=async()=>{
   await p.evaluate(()=>window.releaseOffice());
   await p.waitForFunction(()=>!proofCenter.busy);
  };
  const ready=await hold();
  await p.focus('#body');
  await release();
  assert(await p.evaluate(()=>document.activeElement===$('body')&&!proofCenter.active));
  await p.click('#layoutProofButton');
  assert(await p.isVisible('#proofSaveDoc'));
  await p.click('#proofMinimize');
  const body=await p.inputValue('#body');
  await p.fill('#body',body+'临时变化。');
  await p.waitForFunction(id=>window.released.includes(id),ready.view);
  await p.click('#layoutProofButton');
  assert.match(await p.textContent('#proofState'),/旧结果已舍弃/);
  assert(await p.isHidden('#proofSaves'));
  await p.click('#proofMinimize');
  await p.fill('#body',body);
  await p.click('#layoutProofButton');
  const stopped=await hold();
  await p.click('#layoutProofButton');
  assert(await p.isVisible('#proofCancel'));
  assert(await p.isDisabled('#proofWord'));
  await p.click('#proofCancel');
  assert(await p.evaluate(id=>window.cancels.includes(id)&&proofCenter.busy,stopped.upload));
  assert.match(await p.textContent('#proofState'),/清理临时副本/);
  await release();
  assert.match(await p.textContent('#proofState'),/已取消/);
  assert(await p.evaluate(id=>window.released.includes(id),stopped.view));
  assert(await p.isHidden('#proofSaves'));
  const edited=await hold();
  await p.fill('#body',body+'继续编辑。');
  await p.waitForFunction(id=>window.cancels.includes(id),edited.upload);
  await release();
  assert(await p.evaluate(id=>window.released.includes(id)&&!proofCenter.active,edited.view));
  assert.equal(await p.inputValue('#body'),body+'继续编辑。');
  await p.fill('#body',body);
  await p.click('#layoutProofButton');
  assert.match(await p.textContent('#proofState'),/旧结果已舍弃/);
  assert.equal(await p.locator('#proofResult details').count(),0);
  const switched=await hold();
  await p.evaluate(async()=>importFiles([new File([await docx(model())],'switch.docx')]));
  await p.waitForFunction(id=>window.cancels.includes(id),switched.upload);
  await release();
  assert(await p.evaluate(id=>window.released.includes(id)&&!proofCenter.active,switched.view));
  assert(await p.isVisible('#wordPanel'));
  await p.click('#backDraft');
  await p.click('#layoutProofButton');
  assert.match(await p.textContent('#proofState'),/旧结果已舍弃/);
  assert.equal(await p.evaluate(()=>window.cancels.length),3);
  assert.match(await run('changed'),/旧结果已舍弃/);
  assert(await p.isHidden('#proofSaves'));
  await p.click('#proofClose');
  assert.equal(await p.locator('#proofResult').textContent(),'');
  assert(await p.evaluate(()=>document.activeElement===$('layoutProofButton')));
  assert.deepEqual(errors,[]);
  console.log('Offline proof UI, real DOCX, simulated Office, progress, collapse, cancellation, safe stale replies, editing and restore passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
