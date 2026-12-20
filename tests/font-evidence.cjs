'use strict';
require('./hosted-only.cjs');
// One synthetic letter, one corrupt IndexedDB key. No installed browser profile,
// private fonts, server, screenshots or live public site. No test flag in the app.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const hash=b=>createHash('sha256').update(b).digest('hex');
const source=fs.readFileSync(path.resolve(__dirname,'../dist/LetterAssistant.html'));
const exe=fs.realpathSync(process.env.HEADLESS_EXECUTABLE||'');
assert.match(path.basename(exe),/^(?:chrome-headless-shell|headless_shell)(?:\.exe)?$/i);
const key=require('../src/faces.json').find(r=>r.id==='sunTtf').sha;
const url='https://font-check.invalid/';
// An ephemeral control, never distributed. The two requested faces really
// are the repository's OFL fonts. The live app never substitutes their IDs.
function openTemplate(){
 let html=source.toString();
 const files=[];
 for(const [id,name,bits] of [['fang','LetterFang',8],['sunTtf','Song',0]]){
  const row=require('../src/faces.json').find(r=>r.id===id);
  const buffer=fs.readFileSync(path.resolve(__dirname,'../fonts/'+name+'.ttf'));
  const token=JSON.stringify(row);assert(html.includes(token));
  html=html.replaceAll(token,JSON.stringify({...row,bytes:buffer.length,sha:hash(buffer),bits,source:name+'.ttf'}));
  files.push({name:name+'.ttf',mimeType:'font/ttf',buffer});
 }
 return {files,html:html.replaceAll('仿宋_GB2312','Letter Fang').replaceAll('宋体','Letter Song')};
}
// Real bundled members, with the browser's own Blob, ZIP reader and Web Crypto.
// Corrupt only the second inspection. File size, member name and CRC declaration
// stay the same, so a metadata-only cache would incorrectly reuse the first face.
async function exportSnapshot(){
 restore({...getDraft(),body:'工作中心核对。',typography:{},embed:true});render();
 const m={...model(),faceIDs:[],subsetFonts:false};
 const plan=await fontRoles.inspect(m),file=await writeLetter(m,null);
 let reads=0,bytes=0;
 const arrayBuffer=Blob.prototype.arrayBuffer;
 let first;
 try{
  Blob.prototype.arrayBuffer=function(){
   reads++;bytes+=this.size;return arrayBuffer.call(this);
  };
  first=await fontDocxProof.examine(file,plan);
 }finally{Blob.prototype.arrayBuffer=arrayBuffer}
 const raw=new Uint8Array(await file.arrayBuffer());
 const expected=await filing.digest(file);
 const view=new DataView(raw.buffer);
 let member;
 for(let at=0;view.getUint32(at,true)===0x04034b50;){
  const size=view.getUint32(at+18,true),len=view.getUint16(at+26,true);
  const name=new TextDecoder().decode(raw.subarray(at+30,at+30+len));
  const data=at+30+len+view.getUint16(at+28,true);
  if(name==='word/fonts/font1.odttf'){member=data;break}
  at=data+size;
 }
 if(!member)throw Error('missing test member');
 raw[member]|=6; // invalid raw DEFLATE block type
 const damaged=await fontDocxProof.examine(new Blob([raw]),plan);
 return {reads,bytes,size:file.size,hashMatch:first.packageHash===expected,
  states:[first.out.body.state,first.out.title.state],after:damaged.out.body.state,
  changed:!!damaged.packageHash&&damaged.packageHash!==expected,exact:damaged.exact};
}
async function positive(page,fixture,downloads){
 await page.goto(url);
 await page.evaluate(async()=>{
  await songReady;
  restore({version:1,subject:'关于核对示例字形的函',to:'示例收文单位',body:'工作中心核对。',
   org:'演示中心',branch:'',date:'2026-09-01',signDate:'2026-09-01',level:'普通',seq:'012',stem:'DEMO',embed:true});
  render();await document.fonts.ready;
 });
 await page.click('#proofToggle');
 await page.setInputFiles('#fontFiles',fixture.files);
 await page.waitForFunction(()=>$('proofImport').textContent.includes('已核对 2'));
 await page.click('#proofInspect');
 const state=()=>page.evaluate(()=>({badge:$('proofBadge').textContent,details:$('proofRoles').textContent,
  state:$('proofPanel').dataset.state,msg:$('proofStatus').textContent}));
 await page.waitForFunction(()=>$('proofRoles').childElementCount===2);
 const before=await state();
 assert.match(before.badge,/预览字库及用字已核对/,JSON.stringify(before));
 await page.click('#proofExport');
 await page.waitForFunction(()=>!$('export').disabled);
 const denied=await state();
 assert.match(denied.badge,/请确认嵌入授权/,JSON.stringify(denied));
 assert.deepEqual(downloads,[]);
 await page.check('#proofRights');
 const downloaded=page.waitForEvent('download');
 await page.click('#export');
 await page.waitForFunction(()=>!$('export').disabled);
 const fresh=await state();
 assert.equal(fresh.state,'ok',JSON.stringify(fresh));
 await page.waitForFunction(()=>!$('proofReopen').disabled);
 const download=await downloaded;
 assert.equal(downloads.length,1);
 const path=await download.path();
 const data=fs.readFileSync(path);
 await page.evaluate(()=>$('proofFile').addEventListener('change',e=>{window.testFile=e.target.files[0]},{capture:true,once:true}));
 await page.setInputFiles('#proofFile',{name:'control.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:data});
 await page.waitForFunction(()=>!$('proofReopen').disabled);
 const reopened=await state();
 assert.equal(reopened.state,'ok',JSON.stringify(reopened));
 for(const file of fixture.files)assert(reopened.details.includes(hash(file.buffer).slice(0,12)));
 const out=await page.evaluate(async()=>{
  const f=window.testFile,zip=await wordArchive.open(f);
  const p=await fontRoles.inspect(model());
  const info=await fontDocxProof.examine(f,p);
  const {used}=await wordFontReport.scan(zip);
  return {pages:p.pages,embedded:zip.paths.filter(n=>n.endsWith('.odttf')).length,
   names:used.filter(f=>f.identity.length).map(f=>[f.name,f.identity[0].state]),
   proof:Object.values(info.out).map(r=>({name:r.family,hash:r.hash,exact:r.exact,missing:r.missing}))};
 });
 assert.equal(out.embedded,2);
 assert.deepEqual(out.proof.map(r=>r.hash).sort(),fixture.files.map(f=>hash(f.buffer)).sort());
 assert(out.proof.every(r=>r.exact&&r.missing===0));
 assert(out.names.length===2&&out.names.every(([,s])=>s==='matched'));
 // Keep exactly the same obfuscated font files. Swap the declarations on
 // an in-memory copy. Both readers must reject the wrong internal family.
 const swapped=require('node:child_process').execFileSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),
  ['-IB','-c',[
   'import sys,io,zipfile',
   'buf=io.BytesIO()',
   'with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as a,zipfile.ZipFile(buf,"w") as b:',
   ' for f in a.infolist():',
   '  v=a.read(f)',
   '  if f.filename=="word/fontTable.xml":',
   '   assert b"Letter Song" in v and b"Letter Fang" in v',
   '   v=v.replace(b"Letter Song",b"PLACEHOLDER").replace(b"Letter Fang",b"Letter Song").replace(b"PLACEHOLDER",b"Letter Fang")',
   '  b.writestr(f,v)',
   'sys.stdout.buffer.write(buf.getvalue())'
  ].join('\n')],{input:data,maxBuffer:32*1024*1024});
 await page.evaluate(()=>$('proofFile').addEventListener('change',e=>{window.testFile=e.target.files[0]},{capture:true,once:true}));
 await page.setInputFiles('#proofFile',{name:'mismatch.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:swapped});
 await page.waitForFunction(()=>!$('proofReopen').disabled);
 const mismatch=await state();
 assert.match(mismatch.badge,/字库身份不符/);assert.match(mismatch.details,/内部名称/);
 assert.doesNotMatch(mismatch.details,/已嵌备用|常规字面匹配/);
 const original=await page.evaluate(async()=>{
  const {used}=await wordFontReport.scan(await wordArchive.open(window.testFile));
  return used.filter(f=>f.identity.length).map(f=>[f.name,f.identity[0].state,f.embedded]);
 });
 assert(original.length===2&&original.every(([,s,e])=>s==='mismatch'&&e==='none'),JSON.stringify(original));
 await page.setInputFiles('#proofFile',{name:'control.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:data});
 await page.waitForFunction(()=>$('proofPanel').dataset.state==='ok');
 await page.fill('#body','工作中心核对。下一段');
 await page.waitForFunction(()=>$('proofPanel').dataset.state!=='ok');
 return {template:'OFL control only',controlHash:hash(fixture.html),denied:denied.badge,verified:fresh.badge,
  mismatch:mismatch.badge,original,
  reopened:reopened.badge,wordBytes:data.length,wordSHA256:hash(data),...out,clearedAfterChange:true};
}
(async()=>{
 const fixture=process.argv[2]==='--ofl-control'?openTemplate():null;
 const browser=await chromium.launch({headless:true,executablePath:exe,args:['--disable-background-networking','--disable-component-update','--no-first-run']});
 try{
  const context=await browser.newContext({offline:true,serviceWorkers:'block',permissions:[],locale:'zh-CN',acceptDownloads:true});
  const unexpected=[],downloads=[],errors=[];
  await context.route('**/*',route=>{
   const r=route.request();
   if(r.isNavigationRequest()&&r.method()==='GET'&&[url,url+'seed'].includes(r.url())){
    return route.fulfill({contentType:'text/html; charset=utf-8',body:r.url()===url?(fixture?.html||source):'<title>isolated</title>'});
   }
   unexpected.push(r.resourceType());return route.abort();
  });
  await context.addInitScript(()=>{
   const Face=FontFace;
   window.FontFace=class extends Face{
    constructor(family,bytes,opts){
     if(typeof bytes==='string'&&/local\(/i.test(bytes))throw Error('simulated unavailable local name');
     super(family,bytes,opts);
    }
   };
  });
  const page=await context.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.on('dialog',d=>{errors.push('Unexpected '+d.type());return d.dismiss()});
  page.on('download',d=>downloads.push(d));
  if(fixture){
   page.setDefaultTimeout(18000);
   const result=await positive(page,fixture,downloads);
   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
   console.log(JSON.stringify({html:hash(source),engine:browser.version(),...result,errors,unexpected},null,2));
   await context.close();return;
  }
  await page.goto(url+'seed');
  await page.evaluate(key=>new Promise((ok,fail)=>{
   // An old name-only notice must not suppress a new invalid-cache warning.
   localStorage.setItem('letter.notice.fonts.2','宋体、仿宋_GB2312');
   const open=indexedDB.open('LetterAssistant.fonts.1',1);
   open.onupgradeneeded=()=>open.result.createObjectStore('files');
   open.onerror=()=>fail(open.error);
   open.onsuccess=()=>{
    const db=open.result,tx=db.transaction('files','readwrite');
    tx.objectStore('files').put(new Uint8Array([1,2,3]),key);
    tx.oncomplete=()=>{db.close();ok()};tx.onabort=()=>fail(tx.error);
   };
  }),key);
  await page.goto(url);
  const before=await page.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   const item=officeFaces.get('sunTtf');
   const loaded=await personalFonts.ensure(['sunTtf']);
   const availability=Object.fromEntries(await fontAvailability.check(['宋体','仿宋_GB2312']));
   let read='';try{await personalFonts.data(item)}catch(e){read=e.message}
   restore({version:1,subject:'关于核对示例字形的函',to:'示例收文单位',body:'工作中心核对𠮷。',
    org:'演示中心',branch:'',date:'2026-09-01',signDate:'2026-09-01',level:'普通',seq:'012',stem:'DEMO',
    typography:{title:'sunTtf',body:'sunTtf'},embed:true});
   render();
   await document.fonts.ready;
   return {loaded,read,availability,option:$('fontBody').querySelector('option[value=sunTtf]').text,
    catalog:$('fontCount').textContent,banner:$('fontReminder').textContent,has:personalFonts.has(item),
    hidden:$('officeNews').hidden||$('fontReminder').hidden||$('remindImport').hidden,
    text:JSON.stringify(getDraft()),duplicateIds:[...document.querySelectorAll('[id]')].filter(el=>$(el.id)!==el).map(el=>el.id)};
  });
  assert.deepEqual(before.loaded,[false]);assert.equal(before.has,false);
  assert.equal(before.read,'字体校验失败');
  assert.equal(before.availability['宋体'],'unconfirmed');
  assert.match(before.option,/校验失败/);assert.match(before.catalog,/已核验 0 款/);
  assert.match(before.banner,/未确认/);assert.doesNotMatch(before.banner,/未检出|未安装/);
  assert.equal(before.hidden,false);assert.match(before.banner,/宋体.*重新导入/);
  assert.deepEqual(before.duplicateIds,[]);
  await page.click('#proofToggle');
  await page.waitForFunction(()=>$('proofRoles').children.length===2);
  const status=()=>page.evaluate(()=>({badge:$('proofBadge').textContent,bar:$('bodyFont').textContent,
   message:$('proofStatus').textContent,roles:$('proofRoles').textContent,mini:$('proofMini').textContent,
   flash:$('flash').textContent,state:$('proofPanel').dataset.state}));
  const preview=await status();
  assert.match(preview.bar,/Letter Song/);assert.match(preview.roles,/U\+20BB7/);
  assert.match(preview.mini,/Letter Song/);assert.doesNotMatch(preview.bar,/宋体 · TTF/);
  const cdp=await context.newCDPSession(page);
  await cdp.send('DOM.enable');await cdp.send('CSS.enable');
  const {root}=await cdp.send('DOM.getDocument');
  const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'.lettername'});
  const face=(await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts.map(f=>f.postScriptName);
  await cdp.detach();
  assert.deepEqual(face,['LetterSong-Regular']);
  await page.check('#proofRights');
  await page.click('#proofExport');
  await page.waitForFunction(()=>!$('export').disabled);
  const blocked=await status();
  assert.match(blocked.badge,/精确导出已停止/,JSON.stringify(blocked));
  assert.deepEqual(downloads,[]);
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#proofFallback')]);
  assert.match(download.suggestedFilename(),/-字体替代版\.docx$/);
  const data=fs.readFileSync(await download.path());
  const fallback=await status();
  assert.match(fallback.badge,/替代版 · 未嵌字/);
  const after=await page.evaluate(async({key,bytes})=>{
   const raw=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0));
   const zip=await wordArchive.open(new File([raw],'synthetic.docx'));
   const saved=await new Promise((ok,fail)=>{
    const req=indexedDB.open('LetterAssistant.fonts.1',1);
    req.onerror=()=>fail(req.error);
    req.onsuccess=()=>{const db=req.result,tx=db.transaction('files'),r=tx.objectStore('files').get(key);
     tx.oncomplete=()=>{db.close();ok(Array.from(r.result))};tx.onabort=()=>fail(tx.error)};
   });
   return {saved,mode:fontProof.mode(),draft:JSON.stringify(getDraft()),hasText:zip.source.includes('工作中心核对𠮷。'),
    declarations:zip.doc.getElementsByTagNameNS('*','rFonts').length,hasSong:zip.source.includes('w:eastAsia="宋体"'),
    embedded:zip.paths.filter(x=>/\/(?:fonts\/|fontTable\.)/.test(x))};
  },{key,bytes:data.toString('base64')});
  assert.deepEqual(after.saved,[1,2,3]);assert.equal(after.draft,before.text);assert.equal(after.mode,'strict');
  assert.deepEqual(after.embedded,[]);assert(after.hasText&&after.hasSong&&after.declarations>0);
  const proof=await page.evaluate(exportSnapshot);
  assert.equal(proof.reads,1);assert.equal(proof.bytes,proof.size);assert(proof.hashMatch);
  assert.deepEqual(proof.states,['matched','matched']);
  assert.equal(proof.after,'unknown');assert(proof.changed&&!proof.exact);
  console.log('Generated DOCX inspection',proof);
  assert.equal(downloads.length,1);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log(JSON.stringify({html:hash(source),engine:browser.version(),cache:before.read,availability:before.availability,banner:before.banner,
   preview:preview.bar,titleFace:face,blocked:blocked.badge,fallback:fallback.badge,downloaded:downloads.length,
   wordSHA256:hash(data),wordBytes:data.length,embeddedFiles:after.embedded.length,declarations:after.declarations,
   requestedNamePreserved:after.hasSong,missingCharacterPreserved:after.hasText,mode:after.mode,unchangedDraft:true,unchangedCache:true,
   errors,unexpected},null,2));
  await context.close();
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
