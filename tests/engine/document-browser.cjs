'use strict';
// Real built HTML, no CSP changes or runtime downloads. Use the same build
// without WebAssembly in a second context as the compatibility control.
require('../hosted-only.cjs');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),path=require('node:path');
const {sample,verify}=require('../batch/sheet-reader.cjs');
const {execFileSync}=require('node:child_process');
const url=pathToFileURL(path.resolve('dist/LetterAssistant.html')).href+'#editor';
async function editor(browser,enable,observe=false){
 const p=await browser.newPage({offline:true,viewport:{width:1450,height:960}});
 p.setDefaultTimeout(18000);
 p.on('pageerror',e=>{console.error(e);process.exitCode=1});
 p.on('dialog',d=>d.accept());
 p.on('request',r=>{if(/^https?:/.test(r.url()))throw Error('Unexpected network request')});
 await p.addInitScript(({enable,observe})=>{
  // ZIP dates must match across runs. Do not change performance.now().
  window.Date=new Proxy(Date,{construct:(ctor,args,t)=>Reflect.construct(ctor,args.length?args:[1893456000000],t)});
  window.calls={};
  if(!enable){window.WebAssembly=undefined;return}
  if(!observe)return;
  const Instance=WebAssembly.Instance;
  WebAssembly.Instance=class{
   constructor(module){
    const real=new Instance(module),e=real.exports;
    if(!e.lookup||!e.characters||!e.update)return real;
    this.exports={...e};
    for(const key of ['update','lookup','characters']){
     this.exports[key]=(...args)=>{calls[key]=(calls[key]||0)+1;return e[key](...args)};
    }
   }
  };
 },{enable,observe});
 await p.goto(url);
 await p.waitForSelector('.paper');
 await p.evaluate(async()=>{
  await songReady;await document.fonts.ready;
  restore({...defaults(),org:'虚构甲单位',branch:'示例部门',to:'虚构接收单位',stem:'DEMO',
   subject:'离线文件核验函',date:'2027-02-03',signDate:'2027-02-03',seq:'007',embed:false});
  render();
 });
 return p;
}
async function checkUI(browser){
 const p=await editor(browser,true,true);
 const priority=await p.evaluate(()=>{
  const saved=getDraft(),seen=[saved.level];
  for(const value of ['紧急','加急']){
   document.querySelector('#entry input[name=level][value="'+value+'"]').click();
   seen.push(getDraft().level);
  }
  restore(saved);render();
  seen.push(getDraft().level);
  return seen;
 });
 assert.deepEqual(priority,['普通','紧急','加急','普通']);
 console.log('PASS live priority clicks and draft restore',priority.join(' -> '));
 const read=opts=>p.evaluate(async b64=>{
  void letterBatchUI;
  const file=new File([from64(b64)],'合成.xlsx');
  return letterBatchReader.read(file);
 },sample(opts).toString('base64'));
 const xlsx={extra:{'xl/unselected.bin':Buffer.alloc(131076,42)}};
 verify(await read(xlsx));
 assert((await p.evaluate(()=>calls.update))>=2);
 await assert.rejects(read({...xlsx,crc:'xl/unselected.bin'}),/CRC/);
 const archive=await p.evaluate(async()=>{
  const before=calls.update;
  const raw=new Uint8Array(131077).fill(43);
  const zip=await letterBatchWorkbook.zip([{name:'synthetic.bin',data:raw}]);
  const header=new DataView(await zip.slice(0,30).arrayBuffer());
  return {updates:calls.update-before,crc:header.getUint32(14,true),size:header.getUint32(22,true)};
 });
 assert.equal(archive.size,131077);assert.equal(archive.updates,3);
 assert.equal(archive.crc,require('node:zlib').crc32(Buffer.alloc(131077,43)));
 const field=p.locator('#body');
 await field.fill('');await field.focus();
 await p.keyboard.insertText('消防联动控制');
 const hint=p.locator('#body+.letterCompletion');
 await hint.waitFor({state:'visible'});
 assert.equal(await field.inputValue(),'消防联动控制');
 assert.equal(await hint.getAttribute('data-candidate-source'),'general');
 await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'消防联动控制盘');
 await p.keyboard.press('Control+z');assert.equal(await field.inputValue(),'消防联动控制');
 // The first query must be usable even while the public index is pending.
 // Exercise the real input controller again after the idle handover.
 await p.evaluate(()=>new Promise(done=>requestIdleCallback(()=>done(true))));
 const beforeNext=await p.evaluate(()=>calls.lookup||0);
 await field.fill('');await field.focus();
 await p.keyboard.insertText('变频恒压供水');
 await hint.waitFor({state:'visible'});
 assert.equal(await hint.getAttribute('data-candidate-source'),'general');
 assert(await p.evaluate(n=>calls.lookup>n,beforeNext));
 await p.keyboard.press('Tab');assert.equal(await field.inputValue(),'变频恒压供水机组');
 await p.keyboard.press('Control+z');assert.equal(await field.inputValue(),'变频恒压供水');
 const state=await p.evaluate(()=>{
  const text='核对现场𠀀。\r\n'.repeat(409);
  const doc=letterFormatSource.fromText(text);
  if(doc.blocks.map(b=>b.text+b.eol).join('')!==text||northLayout.characters(text)!==409*6)throw Error('UTF-16');
  const {characters}=calls;
  if(northLayout.cursor('甲𠀀'.repeat(1200)).at(2400)!==3600)throw Error('offset');
  if(northLayout.characters('甲'.repeat(3000)+' ')!==3000)throw Error('sparse');
  if(characters!==calls.characters)throw Error('JS path changed');
  const img=atob(logo.split(',')[1]);
  const bytes=img.slice(0,2)+('\xff\xfe\xff\xfe'+'M'.repeat(65532)).repeat(18)+img.slice(2);
  const photo={w:247,h:71,url:'data:image/jpeg;base64,'+btoa(bytes)};
  restore({...getDraft(),body:'测试重开正文。',embed:false,blocks:[{kind:'photo',caption:'合成图片',pics:[photo]}]});render();
  return {...calls};
 });
 assert(state.characters>0);
 const [download]=await Promise.all([p.waitForEvent('download'),p.click('#export')]);
 const file=await download.path();
 execFileSync('python3',['-B','-c','import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None and max(f.file_size for f in z.infolist())>1048576',file]);
 const threads=await Promise.all(p.workers().map(w=>w.evaluate(()=>self.name==='Office DOCX'&&
   typeof letterDocumentCore!=='undefined'&&letterDocumentCore.crc(new Uint8Array([49,50,51,52,53,54,55,56,57]),-1)===~0xcbf43926)));
 assert(threads.includes(true),'worker finished with a ready Rust instance');
 const before=await p.evaluate(()=>calls.update);
 const upload=await p.evaluateHandle(()=>{
  const el=document.createElement('input');el.type='file';return el;
 });
 await upload.asElement().setInputFiles(file);
 const result=await p.evaluate(async el=>{
  const snapshot=await wordArchive.open(new File([el.files[0]],'回读.docx'));
  let largest=0;
  for(const name of snapshot.paths.filter(s=>s.startsWith('word/media/')))
   largest=Math.max(largest,(await snapshot.resource(name)).length);
  return {largest,text:snapshot.source.includes('测试重开正文。'),calls};
 },upload);
 assert(result.text&&result.largest>1048576&&result.calls.update>before);
 console.log('PASS offline XLSX, corrupt unused part rejected, batch ZIP CRC, Tab, Undo, UTF-16, offline worker DOCX and re-import',result);
 await p.close();
}
async function pair(browser){
 const js=await editor(browser,false),rust=await editor(browser,true);
 const run=p=>p.evaluate(async()=>{
  const raw=Uint8Array.from({length:8388608},(_,i)=>i^(i>>>4));
  const mix='项目𠀀 行A1\t复核😊\u3000'.repeat(3000);
  const spaced='本次核查情况说明，已收到相关信息。'.repeat(2200)+' ';
  const many='现场巡查记录。\r\n'.repeat(1500);
  const keys=['消防联动控制','系统管','现场核对消防联动控制','无其他需要处理','检查验收记录完成','设备运行情况'];
  const start=performance.now();
  await letterDocumentCore.prepare();
  const cold=performance.now()-start;
  const active=letterDocumentCore.crc(raw.subarray(0,12),-1)!==undefined;
  const prior=letterGeneralOfficeLexicon.resolve(keys[0]);
  await letterDocumentCore.prepare();
  await new Promise(done=>requestIdleCallback(()=>done(true)));
  if(JSON.stringify(prior)!==JSON.stringify(letterGeneralOfficeLexicon.resolve(keys[0])))throw Error('index handover');
  const photo=new Blob([raw],{type:'image/jpeg'});
  const write=makeDocx({},{}).packParts;
  const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).join('.');
  const pack=()=>write([['word/media/synthetic.bin',photo]]);
  const fingerprint=await digest(await pack());
  let guard=0;
  window.measure=async()=>{
   const times={};
   function timed(label,n,fn){
    const t=performance.now();
    for(let i=0;i<n;i++)guard^=fn(i);
    times[label]=(performance.now()-t)/n;
   }
   timed('crc8MiB',3,()=>documentCRC(raw));
   timed('mixedCount',70,()=>northLayout.characters(mix));
   timed('sparseCountJSControl',90,()=>northLayout.characters(spaced));
   timed('offsetsJSControl',75,()=>northLayout.positions(mix).length);
   timed('linesJSControl',6,()=>letterFormatSource.fromText(many).blocks.length);
   timed('terms1000',15,()=>{let n=0;for(let j=0;j<1000;j++)n+=letterGeneralOfficeLexicon.resolve(keys[j%keys.length])?.count||0;return n});
   const t=performance.now(),file=await pack();times.pack8MiB=performance.now()-t;
   return {guard,times,size:file.size};
  };
  await window.measure();
  return {active,cold,fingerprint};
 });
 const a=await run(js),b=await run(rust);
 assert(!a.active&&b.active);assert.equal(a.fingerprint,b.fingerprint);
 const rows=[[],[]],pages=[js,rust];
 for(let r=0;r<7;r++){
  const order=r%2?[1,0]:[0,1];
  for(const i of order)rows[i].push(await pages[i].evaluate(()=>window.measure()));
  assert.equal(rows[0][r].guard,rows[1][r].guard);assert.equal(rows[0][r].size,rows[1][r].size);
 }
 const summary={};
 for(const key of Object.keys(rows[0][0].times)){
  const [fallback,wasm]=rows.map(list=>list.map(r=>r.times[key]).sort((x,y)=>x-y)[3]);
  summary[key]={fallback,wasm};
 }
 console.log('Seven alternating rounds in Chrome, median ms including transfer and clear, cold prepare separate',JSON.stringify({coldMs:b.cold,summary}));
 console.log('Sample times ms',JSON.stringify(rows.map(list=>list.map(r=>r.times))));
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{await checkUI(browser);await pair(browser)}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
