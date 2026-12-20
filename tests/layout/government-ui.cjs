'use strict';
// Chinese official document. Hosted, no GUI, network, user documents or installed private fonts.
require('../hosted-only.cjs');
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const errors=[];
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1420,height:860}});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('external request')});
  p.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
  await p.goto(pathToFileURL(process.argv[2]).href);
  await p.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   const member=from64(fontResource(0)),header=new DataView(member.buffer,member.byteOffset,32);
   const identity=[8,header.getUint32(4,true),header.getUint32(8,true),await letterSfnt.fingerprint(member.subarray(32))];
   const match=(key,id=identity)=>fontSources.matchedMember('Letter Fang',key,id);
   const key='{1E66E4F0-2C57-43A5-BFEC-6071388A3391}',stock=await match(key);
   if(!stock||stock.meta.missing('正文').count||!stock.meta.missing('\u{10ffff}').count||
    await match(key.slice(1,-1))||await match(key.replace('1E66','FE66'))||
    await match(key,identity.map((v,i)=>i===3?'0'.repeat(64):v)))throw Error('font binding or negative evidence');
   member[member.length-7]^=1;
   let rejected=false;
   try{fontSources.decodeMember(0,member)}catch{rejected=true}
   if(!rejected)throw Error('damaged compressed font');
   const clean=from64(fontResource(0)),wrong=new Uint8Array(header.getUint32(4,true));
   let badPreview=false;
   try{fontSources.decodeMember(0,clean,false,wrong)}catch{badPreview=true}
   if(!badPreview)throw Error('unchecked early font bytes');
   const d={...projectDocs.blank('公告'),layout:'red',title:'关于开展年度公共设施巡检及各项安全排查工作的公告',
    issuer:'示例办公室',dept:'',to:'各单位:',number:'示办[2026]1号',date:'2026-08-03',embed:false,
    body:'一、检查安排\n（一）工作范围\n1.检查记录\n（1）要求\n'+('现场巡检。请核对每一项内容。\n'.repeat(34)).trim()};
   if(!projectUI.openDraft(d,true))throw Error('synthetic document failed to open');
  });
  await p.selectOption('#docStandard','government');
  await p.waitForSelector('#govPanel');
  await p.selectOption('#govUrgency','加急');
  await p.fill('#govSigner','示例甲');
  await p.check('#govSeal');
  await p.click('#govReview summary');
  await p.waitForFunction(()=>$('govFindings').textContent.includes('§7.2.5'));
  await p.check('#govAdjust');
  await p.selectOption('#govLines','20');
  await p.selectOption('#govColumns','26');
  await p.fill('#govReason','单位格式例外，仅存草稿');
  await p.waitForFunction(()=>$('govFindings').textContent.includes('20 行 × 26 字'));
  assert.deepEqual(await p.evaluate(()=>projectUI.get().gov.grid),{rows:20,columns:26,reason:'单位格式例外，仅存草稿'});
  await p.uncheck('#govAdjust');
  assert.equal(await p.evaluate(()=>projectUI.get().gov.grid),undefined);
  assert.match(await p.evaluate(()=>{try{projectDocs.prepare(projectUI.get())}catch(e){return e.message}return ''}),/六角括号/);
  await p.click('#govNumber');
  const proof=await p.evaluate(async()=>{
   const m=projectUI.check();if(!m)throw Error($('report').textContent);
   const label=document.querySelector('#sheets .docMainTitle');
   const box=sel=>document.querySelector('#sheets '+sel).getBoundingClientRect();
   const num=box('[data-number]'),sign=box('[data-number] + span');
   if(Math.abs(num.top-sign.top)>1||num.right>=sign.left||num.height>50)throw Error('signer and document number must share a row');
   if(!label.style.fontFamily.includes('Times New Roman')||label.getAttributeNames().some(k=>k.includes('"')))
    throw Error('quoted font-family interrupted the style attribute');
   const footer=Array.from(document.querySelectorAll('#sheets .paper .pagenum'),e=>[getComputedStyle(e).textAlign,e.textContent]);
   const pkg=await wordArchive.open(new File([await docx(m,'fallback')],'sample.docx'));
   const state=JSON.parse(JSON.stringify(projectUI.get()));
   const {m:only}=projectDocs.prepare(state);
   const body=only.items.find(b=>b.field==='body'&&!b.level);
   // One line remains on the first page. A fourth-level heading must
   // travel with its following paragraph, with the marker on the first line.
   const {m:edge}=projectDocs.prepare({...state,body:'(2) 复核事项\n请按原记录复核。'});
   const tail=edge.items.filter(b=>b.field==='body');
   edge.items=[...Array.from({length:21},()=>({...body,text:'文',keep:false})),...tail];
   const issues=projectPreview.render(edge);
   const sheets=[...document.querySelectorAll('#sheets .paper')];
   const last=[...sheets.at(-1).querySelectorAll('.docP[data-field="body"]')];
   if(issues.length||sheets.length!==2||tail.length!==2||last.length!==2||last.some((el,i)=>el.textContent!==tail[i].text))
    throw Error('fourth-level heading left alone at the page boundary');
   const mark=document.createRange(),start=last[0].firstChild;
   mark.setStart(start,0);mark.setEnd(start,'(2) 复'.length);
   // Latin and CJK fonts may produce several rectangles on the same line.
   const boxes=[...mark.getClientRects()].filter(r=>r.width&&r.height);
   if(!boxes.length||Math.max(...boxes.map(r=>r.top))>=Math.min(...boxes.map(r=>r.bottom)))
    throw Error('heading number split from its first character');
   only.items=[{...body,text:'文'.repeat(22*28-2)}];
   projectPreview.render(only);
   const pages=document.querySelectorAll('#sheets .paper').length;
   const pt=document.querySelector('#sheets .docP');
   const lines=Math.round(pt.offsetHeight/parseFloat(getComputedStyle(pt).lineHeight));
   return {fields:m.gov.fields,reserve:m.gov.reserve,footer,pages,lines,
    tags:pkg.source.includes('LA.gov.signer'),even:pkg.paths.includes('word/footer2.xml'),
    custom:pkg.paths.includes('docProps/custom.xml'),
    restored:JSON.stringify(projectDocs.prepare(state).m.gov)===JSON.stringify(m.gov)};
  });
  assert.equal(proof.fields.number,'示办〔2026〕1号');
  assert.equal(proof.fields.signer,'示例甲');assert.equal(proof.fields.urgency,'加急');
  for(const k of ['tags','custom','even','restored','reserve'])assert.ok(proof[k],k);
  assert.ok(proof.footer.length>=2);
  proof.footer.forEach((x,i)=>assert.deepEqual(x,[i%2?'left':'right','— '+(i+1)+' —']));
  assert.deepEqual([proof.pages,proof.lines],[1,22]);
  assert.deepEqual(errors,[]);
  console.log('PASS isolated official document controls, DOCX reopen, odd/even footer, 614 CJK characters + 2 indents fit 22 lines in preview');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
