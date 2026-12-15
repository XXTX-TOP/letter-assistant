'use strict';
// Two isolated negative controls for the catalog and the exact same malformed
// font table, exercised through the public draft inspector and original reader.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const RC1='3eef014eea2a6a4a353d4ff347aa17714ce3df5aa98bd83d81b8d3a7324f02f7';
const NEG='83cb5ceae9ca52cc8a2ac9da2131ebe6f2caab81fc2d7d58d859f71c32822197';

module.exports=async function({isolated,candidate,report,dig,file,control,fonts}){
 const baseline=report.candidate===RC1;
 const input=file('example-1.json');
 assert.equal(dig(fs.readFileSync(input)),'32e5b262fd5b5655269a23c3564b4a11f0e4bd161eb57596788f00684fc1c227');
 const payload=fs.readFileSync(process.env.FONT_NEGATIVE_ZIP);
 assert.equal(dig(payload),'5827a7843b5e76be060d1704af189de152a3251ca3e95434f1c40af1f4670721');
 const buffer=execFileSync('python3',['-IB','-c',
  'from zipfile import ZipFile; import sys,io; sys.stdout.buffer.write(ZipFile(io.BytesIO(sys.stdin.buffer.read())).read("negative.docx.sample"))'],
  {input:payload,maxBuffer:18000000});
 assert.equal(dig(buffer),NEG);
 const bad={name:'mismatch.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer};
 const {context,page,read,open,fill,result}=await isolated('negative',candidate);
 result.input=dig(fs.readFileSync(input));result.sample=NEG;result.regressionEvidence=baseline;
 try{
  // This disposable .invalid origin is created and destroyed by the harness.
  async function cache(write){
   return page.evaluate(async write=>{
    await personalFonts.catalog();
    const key=officeFaces.get('sunTtf').sha;
    return new Promise((resolve,reject)=>{
     const op=indexedDB.open('LetterAssistant.fonts.1',1);
     op.onerror=()=>reject(op.error);
     op.onsuccess=()=>{
      const db=op.result,tx=db.transaction('files',write?'readwrite':'readonly'),store=tx.objectStore('files');
      const req=write?store.put(new Uint8Array([1,2,3]),key):store.get(key);
      tx.oncomplete=()=>{db.close();resolve(write?true:Array.from(req.result))};
      tx.onabort=()=>reject(tx.error);
     };
    });
   },write);
  }
  await cache(true);await page.reload();
  result.cache=await page.evaluate(async()=>{
   const row=officeFaces.get('sunTtf');
   await personalFonts.catalog();
   const prior=(await fontAvailability.check(['宋体'])).get('宋体');
   const [loaded]=await personalFonts.ensure([row.id]);
   let read='unexpected',word=0;
   try{read=(await personalFonts.data(row))?.length||0}catch(e){read=e.message}
   try{word=(await personalFonts.forWord(row))?.length||0}catch(_){}
   return {prior,loaded,read,word,has:personalFonts.has(row),after:(await fontAvailability.check(['宋体'])).get('宋体'),
    option:document.querySelector('#fontBody [value="sunTtf"]').textContent,count:document.getElementById('fontCount').textContent};
  });
  await fill('#open',input);
  await page.waitForFunction(s=>document.querySelector('#body').value===s,JSON.parse(fs.readFileSync(input)).body);
  await open();
  const body=()=>page.locator('#body').inputValue();
  const before=await body();
  await fill('#proofReopen',bad);
  await page.waitForFunction(()=>!document.querySelector('#proofReopen').disabled&&
   document.querySelector('#proofStatus').textContent!=='正在只读核对所选文件。');
  result.reopen=await read();
  result.unchangedDraft=before===await body();
  await page.locator('#proofStrict').check();await page.locator('#proofRights').check();
  await page.locator('#export').click();
  await page.waitForFunction(()=>!document.querySelector('#export').disabled);
  result.blocked=await read();
  await page.evaluate(()=>{
   document.querySelector('#pickWord').addEventListener('change',e=>{window.laTestInput=e.target.files[0]},{capture:true,once:true});
  });
  await page.locator('#pickWord').setInputFiles(bad);
  await page.waitForFunction(()=>!document.querySelector('#wordFonts').hidden&&!document.querySelector('#wordFontRetry').disabled&&
   document.querySelector('#wordFontList').children.length>0);
  const review=()=>page.evaluate(()=>({
   heading:document.querySelector('#wordFontSummary').textContent,
   detail:document.querySelector('#wordFontList').textContent,
   warning:document.querySelector('#wordFonts').classList.contains('needsReview')
  }));
  result.import=await review();
  await page.locator('#wordFonts summary').click();
  await page.locator('#wordFontRetry').click();
  await page.waitForFunction(()=>!document.querySelector('#wordFontRetry').disabled);
  result.retry=await review();
  result.legacy=await page.evaluate(async()=>{
   const file=window.laTestInput;delete window.laTestInput;
   const pkg=await wordArchive.open(file),report=await wordFontReport.scan(pkg);
   const source=await letterSfnt.fingerprint(new Uint8Array(await file.arrayBuffer()));
   return {source,incomplete:report.incomplete,song:report.used.find(row=>row.name==='宋体')};
  });
  result.cacheBytes=await cache(false);
  console.log(baseline?'reproduced RC1':'candidate',result.cache,result.reopen.badge,result.import.heading);
  assert.deepEqual(result.retry,result.import);
  assert.equal(result.cache.loaded,false);assert.equal(result.cache.read,'字体校验失败');
  assert.equal(result.cache.word,0);assert.deepEqual(result.cacheBytes,[1,2,3]);
  assert.equal(result.unchangedDraft,true);assert.equal(result.downloads.length,0);
  assert.match(result.blocked.badge,/精确导出已停止/);
  assert.equal(result.reopen.state,'warn');
  if(baseline){
   assert.equal(result.cache.after,'library');
   assert.match(result.reopen.roles,/已嵌 宋体/);
   return;
  }
  assert.equal(result.cache.prior,'unconfirmed');assert.equal(result.cache.after,'unconfirmed');
  assert.equal(result.cache.has,false);
  assert.equal(result.legacy.source,NEG);assert.equal(result.legacy.incomplete,true);
  const row=result.legacy.song;
  assert.equal(row.declaredFaces.regular,'full');assert.deepEqual(row.embeddedFaces,{});
  assert.equal(row.embedded,'none');assert.equal(row.identity[0].state,'mismatch');
  assert.equal(row.identity[0].hash,'bcbe047f44c0b3bce2a129e4f515072e1e91e563d3a84e3c6b208a1ac54beaef');
  assert.match(result.cache.option,/校验失败/);
  assert.match(result.reopen.badge,/不符/);
  assert.equal(result.reopen.roles.match(/字库身份不符/g)?.length,2);
  assert.match(result.import.heading,/不符/);assert.equal(result.import.warning,true);
  for(const text of [result.import.detail,result.reopen.roles]){
   assert.match(text,/字库身份不符/);assert.match(text,/Letter Song/);assert.match(text,/LetterSong-Regular/);
   assert.doesNotMatch(text,/已嵌 宋体|字库有此版本|同字库|已核对本机/);
  }
 }finally{await context.close()}
 // Same disposable OFL test catalog as web.cjs. Inject stale bytes after a
 // real successful import, then recover by explicitly picking the good file.
 const session=await isolated('repair',control());
 try{
  const {page,fill,result,open,read}=session;
  await fill('#open',input);
  await page.waitForFunction(s=>document.querySelector('#body').value===s,JSON.parse(fs.readFileSync(input)).body);
  await open();
  const check=()=>page.evaluate(async()=>{
   const row=officeFaces.get('sunTtf');
   const names=await fontAvailability.check([row.cn]);
   return {verified:personalFonts.has(row),where:names.get(row.cn),count:document.querySelector('#fontCount').textContent,
    bytes:(await personalFonts.forWord(row))?.length||0,body:document.querySelector('#bodyFont').textContent};
  });
  const importSong=async()=>{
   await fill('#proofPick',[fonts[1]]);
   await page.waitForFunction(()=>personalFonts.has(officeFaces.get('sunTtf'))&&!document.querySelector('#fontPick').disabled);
   await page.waitForFunction(()=>document.querySelector('#proofBadge').textContent==='预览字库及用字已核对');
   return check();
  };
  result.initial=await importSong();
  result.other=await page.evaluate(async()=>Object.fromEntries(await fontAvailability.check(['LetterSong','Songti SC','仿宋','FangSong','Letter  Song'])));
  assert.ok(Object.values(result.other).every(v=>v==='unconfirmed'));
  assert.equal(result.initial.where,'library');assert.equal(result.initial.verified,true);
  assert.equal(result.initial.bytes,fs.statSync(fonts[1]).size);
  await page.locator('#proofRights').check();
  result.error=await page.evaluate(async()=>{
   const row=officeFaces.get('sunTtf');
   await new Promise((resolve,reject)=>{
    const op=indexedDB.open('LetterAssistant.fonts.1',1);
    op.onerror=()=>reject(op.error);
    op.onsuccess=()=>{
     const db=op.result,tx=db.transaction('files','readwrite');
     tx.objectStore('files').put(new Uint8Array([1,2,3]),row.sha);
     tx.oncomplete=()=>{db.close();resolve()};
     tx.onabort=()=>reject(tx.error);
    };
   });
   try{await personalFonts.data(row);return 'unexpected'}catch(e){return e.message}
  });
  await page.waitForFunction(()=>document.querySelector('#bodyFont').textContent.includes('备用')&&
   document.querySelector('#proofRoles').children.length===2);
  result.rejected=await check();result.rejectedUI=await read();
  assert.equal(result.error,'字体校验失败');assert.equal(result.rejected.where,'unconfirmed');
  assert.equal(result.rejected.verified,false);assert.equal(result.rejected.bytes,0);
  assert.equal(await page.locator('#proofRights').isChecked(),false);
  result.repaired=await importSong();assert.deepEqual(result.repaired,result.initial);
  assert.equal(await page.locator('#proofRights').isChecked(),false);
  assert.deepEqual(result.downloads,[]);
  console.log('OFL reimport',result.initial.where,result.rejected.where,result.repaired.where);
 }finally{await session.context.close()}
};
