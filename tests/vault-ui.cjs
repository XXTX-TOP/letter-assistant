'use strict';
require('./hosted-only.cjs');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const {createHash,randomUUID}=require('node:crypto');
const sha=d=>createHash('sha256').update(d).digest('hex');
// Two offline ledgers and an intentionally slow in-memory directory. Native
// crypto and file coordination are checked independently on macOS runners.
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 const objects=new Map(),pending=new Map(),errors=[];
 const chunk=240;
 async function createPage(){
  const tab=await browser.newPage({offline:true});
  let catalog=new Set(),generation=0;
  tab.setDefaultTimeout(12000);
  tab.on('pageerror',e=>errors.push(e.message));
  tab.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('network request')});
  await tab.exposeFunction('simulatedDrive',async({op,token,index,size,id,part,data,last,cursor})=>{
   const name=token+(index?'.lar':'.lad');
   if(op==='status')return {connected:false};
   if(op==='connect')return {id:'a'.repeat(64),connected:true,cloud:false,remembered:false};
   if(op==='disconnect')return {connected:false,forgot:true};
   if(op==='list'){
    const found=new Set([...objects.keys()].filter(k=>k.endsWith('.lar')).map(k=>k.slice(0,64)));
    const reset=cursor!==String(generation),added=[...found].filter(k=>reset||!catalog.has(k)),removed=[...catalog].filter(k=>!found.has(k));
    catalog=found;
    return {reset,added,removed,cursor:String(++generation)};
   }
   if(op==='write'||op==='open'){
    const write=op==='write';
    if(write&&objects.has(name)){
     const existing=objects.get(name);
     if(existing.length!==size||sha(existing)!==token)return {error:'合成目录文件校验不符'};
     return {name,id:'',size,chunk};
    }
    if(!write&&!objects.has(name))return {error:'等待同步',waiting:true};
    const fd=randomUUID(),buf=write?Buffer.alloc(size):objects.get(name);
    pending.set(fd,{name,buf,at:0});
    return {id:fd,name,chunk,size:buf.length};
   }
   if(op==='cancel'){pending.delete(id);return true}
   const tx=pending.get(id);
   if(op==='commit'){
    assert.equal(sha(tx.buf),tx.name.slice(0,64));
    objects.set(tx.name,tx.buf);pending.delete(id);return true;
   }
   assert.equal(tx.at,part*chunk);
   if(op==='push'){tx.at+=Buffer.from(data,'base64').copy(tx.buf,tx.at);return tx.at}
   if(op==='pull'){
    const piece=tx.buf.subarray(tx.at,tx.at+chunk);tx.at+=piece.length;
    if(last)pending.delete(id);return piece.toString('base64');
   }
   throw Error('unexpected operation');
  });
  await tab.addInitScript(()=>{window.webkit={messageHandlers:{letterVault:{postMessage:v=>window.simulatedDrive(v)}}}});
  await tab.goto(pathToFileURL(process.argv[2]).href);
  await tab.waitForSelector('.paper');
  await tab.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))));
  assert.equal(await tab.evaluate(()=>!!filing.database),false);
  return tab;
 }
 const connect=async p=>{
  await p.click('#filingButton');await p.click('#archiveBackup');await p.click('#vaultConnect');
  await p.waitForFunction(()=>letterVault.active&&!letterVault.busy);
  await p.evaluate(()=>letterVault.sync());
 };
 const read=tab=>tab.evaluate(async()=>await filing.summary());
 try{
  const left=await createPage();
  await left.evaluate(async()=>{
   const d=getDraft();d.subject='检查';d.body='合成样本。';
   const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
   const url=canvas.toDataURL('image/png');
   d.blocks=[{kind:'photo',caption:'合成图片',trade:'',drawing:'',place:'',problem:'',advice:'',
    pics:[{url,w:1,h:1},{url,w:1,h:1}]}];
   await filing.message('现场联系',d)();
  });
  // Re-sign the synthetic v1 inventory so failures reach semantic checks.
  await left.evaluate(async()=>{
   const [row]=await filing.summary();
   const {file}=await archivePack.pack([row.id]);
   const n=new DataView(await file.slice(8,12).arrayBuffer()).getUint32(0,true);
   const original=JSON.parse(await file.slice(76,76+n).text());
   const rewrite=async change=>{
    const m=structuredClone(original);change(m);
    const index=new Blob([JSON.stringify(m)]),len=new Uint8Array(4);
    new DataView(len.buffer).setUint32(0,index.size,true);
    return new Blob([file.slice(0,8),len,await filing.digest(index),index,file.slice(76+n)]);
   };
   const reject=async(blob,pattern)=>{
    try{await archivePack.parse(blob)}catch(e){if(pattern.test(e.message))return;throw e}
    throw Error('invalid backup accepted');
   };
   await reject(await rewrite(m=>m.version++),/版本/);
   await reject(await rewrite(m=>m.histories.push(m.histories[0])),/登记编号重复/);
   await reject(await rewrite(m=>m.data.push(m.data[0])),/重复列出/);
   await reject(await rewrite(m=>m.data.pop()),/清单缺少/);
   await reject(file.slice(0,-1),/截断/);
   const changed=new Uint8Array(await file.arrayBuffer());changed[changed.length-1]^=1;
   await reject(new Blob([changed]),/校验不符/);
   const {preview}=await archivePack.parse(file);
   if(preview.duplicate!==1||preview.files!==3||preview.records!==1)throw Error('v1 preview');
   const shared=await rewrite(m=>{
    const log=structuredClone(m.histories[0]);
    log[0].item=log[0].original.id='f'.repeat(32);
    m.histories.unshift(log);
   });
   // The local row has all three objects. A different registration
   // referencing those objects still needs a complete remote source.
   const remote=await rewrite(m=>{
    m.histories[0][0].item=m.histories[0][0].original.id='e'.repeat(32);
   });
   const size=new DataView(await remote.slice(8,12).arrayBuffer()).getUint32(0,true);
   try{
    await archivePack.parse(remote.slice(0,76+size),'',undefined,async()=>undefined);
    throw Error('local cache masked missing remote object');
   }catch(e){if(!/同步原件缺失/.test(e.message))throw e}
   const photo=row.photos[0];
   await filing.transaction(['payload'],s=>s('payload').delete(photo),'readwrite');
   const plan=await archivePack.parse(shared);
   if(plan.preview.added!==1||plan.preview.repair!==1||await filing.read('payload',photo)||
    JSON.stringify(await filing.summary())!==JSON.stringify([row]))throw Error('preview changed ledger or missed shared repair');
   const fix=await archivePack.parse(file);
   if((await fix.restore()).repair!==1)throw Error('repair failed');
   await filing.checked(photo);
  });
  await connect(left);
  assert.equal(objects.size,4,await left.innerText('#vaultMessage'));
  const right=await createPage();
  await connect(right);
  const [r]=await read(right);
  assert.equal(r.mode,'copied');assert.equal(r.sent,undefined);
  // An equal event count and an old receipt cannot suppress a manual
  // verification. Rebuild a damaged local copy from valid remote bytes.
  await right.evaluate(async row=>{
   const photo=await filing.checked(row.photos[0]);
   await filing.transaction(['payload'],s=>{
    s('payload').put(new Blob(['fault']),row.sha);
    s('payload').put(photo.slice(),row.photos[0]); // Same bytes, lost MIME type.
   },'readwrite');
   await letterVault.sync(true);
  },r);
  assert.equal(await right.evaluate(async h=>(await filing.checked(h)).text(),r.sha),'现场联系');
  assert.equal(await right.evaluate(async row=>(await filing.draft(row)).blocks[0].pics
   .filter(p=>p.url.startsWith('data:image/png;base64,')).length,r),2);
  // A stale success receipt must not mask the failure on the next pass.
  const filename=r.sha+'.lad',original=objects.get(filename);
  const damaged=Buffer.from(original);damaged[0]^=1;objects.set(filename,damaged);
  await right.evaluate(()=>letterVault.sync(true));
  assert.match(await right.innerText('#vaultMessage'),/合成目录文件校验不符/);
  await right.evaluate(()=>letterVault.sync());
  assert.match(await right.innerText('#vaultMessage'),/合成目录文件校验不符/);
  assert.equal(objects.get(filename),damaged,'preserve the existing copy for inspection');
  objects.set(filename,original);
  await right.evaluate(()=>letterVault.sync());
  assert.equal(await right.evaluate(()=>letterVault.issue),false);
  await right.evaluate(async()=>{
   if(Object.keys(localStorage).some(k=>k.startsWith('bfwy.vault.')))throw Error('receipt in text quota');
  });
  const event=async(tab,note)=>{
   await tab.evaluate(async note=>{
    const row=(await filing.summary())[0];
    await filing.append(row.id,{action:'memo',note,when:dispatchRules.local(),actor:'示例'},row.events);
   },note);
  };
  await event(left,'修改说明甲');
  await left.evaluate(()=>letterVault.sync());
  assert.equal(objects.size,5,'one more manifest only');
  // The draft and output already exist locally. The last manifest reply
  // can therefore be the last bridge call before an IndexedDB restore.
  right.once('dialog',dialog=>dialog.accept());
  await right.evaluate(async()=>{
   const bridge=window.webkit.messageHandlers.letterVault,request=bridge.postMessage;
   bridge.postMessage=async args=>{
    const result=await request(args);
    if(args.op==='pull'&&args.last)$('vaultForget').click();
    return result;
   };
   try{await letterVault.sync()}finally{bridge.postMessage=request}
  });
  assert.equal(await right.evaluate(()=>letterVault.active),false);
  assert.equal((await read(right))[0].events,0,'disconnected before restore');
  assert.equal(pending.size,0);
  await right.click('#vaultConnect');
  // Reconnecting queues the first sync. A resolved connection alone does
  // not mean that the ledger transaction has committed. Wait for this
  // automatic pass to finish before independently reading IndexedDB.
  await right.waitForFunction(()=>letterVault.active&&!letterVault.busy&&
   $('vaultMessage').textContent.includes('更新台账'));
  assert.equal((await read(right))[0].events,1,await right.innerText('#vaultMessage'));
  assert.equal(await right.evaluate(async id=>(await filing.history(id)).at(-1).event.note,r.id),'修改说明甲');
  // Same revision, incompatible memo. The two independent versions must
  // survive, with no os- or wall-clock-based last-writer-wins.
  await event(left,'冲突甲');await event(right,'冲突乙');
  await left.evaluate(()=>letterVault.sync());await right.evaluate(()=>letterVault.sync());
  await left.evaluate(()=>letterVault.sync());
  for(const [tab,expected] of [[left,'冲突甲'],[right,'冲突乙']]){
   assert.equal(await tab.evaluate(async id=>(await filing.history(id)).at(-1).event.note,r.id),expected);
   assert.match(await tab.innerText('#vaultDiff'),/冲突甲/);
   assert.match(await tab.innerText('#vaultDiff'),/冲突乙/);
  }
  assert.equal(objects.size,7);assert.equal(pending.size,0);assert.deepEqual(errors,[]);
  console.log('Two synthetic ledgers, immutable deduplication, history extension and divergent concurrent edits confirmed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
