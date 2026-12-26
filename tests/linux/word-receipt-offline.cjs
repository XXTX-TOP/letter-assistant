'use strict';
// Standalone negative probes: node tests/linux/word-receipt-offline.cjs
// No Electron, network, GUI, real documents or persistent browser profile.
// A nonzero exit means the synthetic evidence violated an expectation.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const vm=require('node:vm'),{EventEmitter}=require('node:events');
const {createHash,randomUUID,webcrypto}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),linux=path.join(root,'packaging/linux');
const read=name=>fs.readFileSync(path.join(linux,name),'utf8');
const {createDownloads}=require(path.join(linux,'download.cjs'));
const page='letterapp://editor/index.html',suggested='synthetic.docx';
const source=Buffer.from('synthetic-A'),other=Buffer.from('synthetic-B');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const fresh=()=> 'blob:letterapp://editor/'+randomUUID();
function session(folder){
 const ready=[];
 const frame={url:page,send:(key,url)=>ready.push([key,url])};
 const wc={mainFrame:frame,getURL:()=>page,isCrashed:()=>false,isDestroyed:()=>false};
 const win=Object.assign(new EventEmitter(),{webContents:wc,isDestroyed:()=>false});
 const event={sender:wc,senderFrame:frame};
 let destination;
 const dialog={showSaveDialog:async()=>({canceled:!destination,filePath:destination}),showMessageBox:async()=>{}};
 async function arm(url,target){
  destination=target;
  const reply=dl.watch(event,url,source.length,digest(source),suggested);
  await new Promise(ok=>setImmediate(ok));
  assert.deepEqual(ready.splice(0),target?[['letter:ready',url]]:[]);
  return {reply};
 }
 const dl=createDownloads({getPath:k=>k==='userData'?path.join(folder,'letter-assistant-preview'):folder},dialog,()=>win,page);
 function begin(url,target,from=wc){
  destination=target;
  const item=Object.assign(new EventEmitter(),{
   getFilename:()=>suggested,getURL:()=>url,getReceivedBytes:()=>source.length,
   getTotalBytes:()=>source.length,setSavePath(file){this.file=file},
   getSavePath(){return this.file},cancel(){this.emit('done',{},'cancelled')}
  });
  dl.handle({preventDefault(){item.prevented=true}},item,from);
  return item;
 }
 return {dl,event,wc,win,begin,arm};
}
function ledger(folder){
 const rows=[],numbers=[],answers=[],s=session(folder);
 // Build the exact Linux capture adapter, keeping production source unchanged.
 const code=execFileSync('python3',['-I','-B','-c',[
  'import sys, runpy, pathlib',
  'sys.path.insert(0,"packaging")',
  'build=runpy.run_path("packaging/linux/editor.py")',
  'print(build["source"]("filing.js",pathlib.Path("src/filing.js").read_text(encoding="utf8")))'
 ].join('\n')],{cwd:root,encoding:'utf8'});
 const ok=result=>{const req={result};queueMicrotask(()=>req.onsuccess());return req};
 const indexedDB={open:()=>ok({transaction(){
  const tx={objectStore:key=>({put(){},index:()=>({getAll:()=>ok([])}),
   add:r=>{if(key==='rows')rows.push(r)}}),abort:()=>tx.onabort()};
  setImmediate(()=>tx.oncomplete());return tx;
 }})};
 const ctx={indexedDB,crypto:webcrypto,Blob,CustomEvent:class{},letterTools:{projectKey:x=>x,roomKey:x=>x},
  documentCheck:{record:m=>numbers.push(m)},document:{dispatchEvent(){},body:{appendChild(){}},
   createElement:()=>({click(){},remove(){}})},revision:1,projectUI:{active:false},
  getDraft:()=>({org:'fixture'}),$:id=>id==='export'?{}:null,notify(){},
  URL:{createObjectURL:fresh,revokeObjectURL(){}},window:{crypto:webcrypto,indexedDB}};
 const script=[fs.readFileSync(path.join(root,'src/register.js'),'utf8'),code,read('word-renderer.js'),
  '({saveLetterWordFile,filing})'].join('\n');
 const model=vm.runInNewContext(script,ctx);
 async function save(target,bytes=source,interrupt=false){
  ctx.window.saveLetterWord=async(url,length,sha,name,start)=>{
   assert.equal(sha,digest(source));assert.equal(length,source.length);assert.equal(name,suggested);
   const {reply}=await s.arm(url,target);
   if(target)start();
   const item=target?s.begin(url,target):{};
   if(item.file){
    fs.writeFileSync(item.file,bytes);
    item.emit('done',{},interrupt?'cancelled':'completed');
   }
   const status=await reply;answers.push(status?.status||status);return status;
  };
  await model.saveLetterWordFile(new Blob([source]),suggested,{no:'TEST-01',subject:'Synthetic'},1);
  await model.filing.flush();
  assert.equal(model.filing.pending,0);assert.equal(model.filing.failures.size,0);
  return answers.at(-1);
 }
 return {save,rows,numbers};
}
function privateSpool(dir){
 const paths={appData:dir,temp:dir,downloads:dir};
 const app=Object.assign(new EventEmitter(),{setName(){},setPath:(k,v)=>{paths[k]=v},
  getPath:k=>paths[k],enableSandbox(){},requestSingleInstanceLock:()=>true,
  whenReady:()=>new Promise(()=>{})});
 const warnings=[];
 const modules={electron:{app,protocol:{registerSchemesAsPrivileged(){}}},
  'node:fs':fs,'node:path':path,'node:fs/promises':fs.promises,
  './download-staging.cjs':require(path.join(linux,'download-staging.cjs')),
  './desktop.cjs':{profile:()=>null},'./download.cjs':{createDownloads},'./fonts.cjs':{},'./pdf.cjs':{}};
 vm.runInNewContext(read('main.cjs'),{process:{env:{}},require:name=>modules[name],
  console:{warn:(_,code)=>warnings.push(code)}});
 return {app,dir:paths.downloads,warnings};
}
async function probe(dir){
 const failed=[];
 function expect(name,condition,evidence){
  console.log(condition?'PASS':'FAIL',name,JSON.stringify(evidence));
  if(!condition)failed.push(name);
 }
 const target=path.join(dir,suggested),s=session(dir),url=fresh();
 const foreign=session(dir);
 assert.equal(s.dl.watch(foreign.event,url,source.length,digest(source),suggested),'failed');
 const {reply}=await s.arm(url,target);
 assert(s.begin(url,target,foreign.wc).prevented);
 const item=s.begin(url,target);fs.writeFileSync(item.file,source);
 s.wc.mainFrame={...s.event.senderFrame};item.emit('done',{},'completed');
 assert.equal(await reply,'failed');assert(!fs.existsSync(target));
 console.log('PASS foreign sender, foreign download and replaced frame rejected');
 const a=ledger(dir);
 assert.equal(await a.save(undefined),'canceled');
 assert.equal(await a.save(target,source,true),'canceled');
 fs.writeFileSync(target,other,{flag:'wx'});
 assert.equal(await a.save(target),'exists');assert.deepEqual(fs.readFileSync(target),other);
 assert.equal(a.rows.length,0);assert.equal(a.numbers.length,0);
 const renamed=path.join(dir,'chosen.docx');
 assert.equal(await a.save(renamed),'saved');assert.deepEqual(fs.readFileSync(renamed),source);
 assert.equal(a.rows.length,1);assert.equal(a.numbers.length,1);
 console.log('PASS picker cancel, transfer cancel, name collision, one new receipt after retry');
 expect('archive-basename',a.rows[0].name===path.basename(renamed),
  {chosen:path.basename(renamed),stored:a.rows[0].name,mode:a.rows[0].mode});
 const b=ledger(dir),damaged=path.join(dir,'damaged.docx');
 const status=await b.save(damaged,other);
 expect('same-size-discrepancy',status==='failed'&&!fs.existsSync(damaged)&&!b.rows.length&&!b.numbers.length,
  {status,rows:b.rows.length,numbers:b.numbers.length,bytes:other.length,
   archiveEqualsInput:b.rows[0]?.sha===digest(source),
   archiveEqualsDisk:fs.existsSync(damaged)&&b.rows[0]?.sha===digest(fs.readFileSync(damaged))});
 const lost=session(dir),u=fresh(),{reply:answer}=await lost.arm(u,path.join(dir,'lost.docx'));
 const pending=lost.begin(u,path.join(dir,'lost.docx'));
 fs.writeFileSync(pending.file,source);
 pending.cancel=()=>{pending.cancelled=true}; // the host can omit the terminal event
 lost.dl.invalidate();
 assert.equal(await answer,'failed');
 await new Promise(ok=>setImmediate(ok));
 expect('invalidation-without-done',pending.cancelled&&!lost.dl.busy()&&!fs.existsSync(pending.file)&&!fs.existsSync(path.join(dir,'lost.docx')),
  {busy:lost.dl.busy(),stage:fs.existsSync(pending.file),published:fs.existsSync(path.join(dir,'lost.docx'))});
 lost.win.emit('closed');assert(!lost.dl.busy());assert(!fs.existsSync(pending.file));
 console.log('PASS forced closed event releases transfer');
 const empty=privateSpool(dir);empty.app.emit('quit');assert(!fs.existsSync(empty.dir));
 const occupied=privateSpool(dir),partial=path.join(occupied.dir,'fixture.crdownload');
 fs.writeFileSync(partial,source,{flag:'wx'});occupied.app.emit('quit');
 expect('nonempty-spool-quit',!fs.existsSync(partial),{retained:fs.existsSync(partial),warnings:occupied.warnings});
 const child=execFileSync(process.execPath,[__filename,'--stage-child'],{
  cwd:dir,env:{PATH:process.env.PATH,TMPDIR:dir},encoding:'utf8'});
 const stage=path.join(dir,child,'payload');
 assert(/^\.letter-export-[a-zA-Z0-9]{6}$/.test(child));
 const restart=privateSpool(dir);restart.app.emit('quit');
 expect('interrupted-process',!fs.existsSync(stage),{payloadSurvived:fs.existsSync(stage)&&fs.readFileSync(stage).equals(source),
  mode:fs.existsSync(stage)?(fs.statSync(stage).mode&0o777).toString(8):null});
 // A journal entry may never be used to delete a substituted folder or a link target.
 const victim=path.join(dir,'unrelated.txt');
 fs.writeFileSync(victim,source,{flag:'wx'});
 const stranger=privateSpool(dir);
 const link=path.join(stranger.dir,'unrelated.crdownload');
 fs.symlinkSync(victim,link);
 const unrelated=path.join(stranger.dir,'user-notes.docx');
 fs.writeFileSync(unrelated,other,{flag:'wx'});
 stranger.app.emit('quit');
 const again=privateSpool(dir);
 assert.equal(fs.readlinkSync(link),victim);
 assert.deepEqual(fs.readFileSync(victim),source);
 assert.deepEqual(fs.readFileSync(unrelated),other);
 const previous=again.dir+'.moved';
 fs.renameSync(again.dir,previous);
 fs.mkdirSync(again.dir,0o700);
 const replacement=path.join(again.dir,'fixture.crdownload');
 fs.writeFileSync(replacement,other,{flag:'wx'});
 again.app.emit('quit');
 const final=privateSpool(dir);final.app.emit('quit');
 assert.deepEqual(fs.readFileSync(replacement),other);
 assert(fs.existsSync(previous));
 console.log('PASS preserve links, unrelated contents and replaced directories at recovery');
 console.log('Negative probes:',failed.length,failed.join(', '));
 if(failed.length)process.exitCode=1;
}
if(process.argv[2]==='--stage-child'){
 const dir=process.cwd();
 assert(/^lx-receipt-/.test(path.basename(dir)));
 const s=session(dir),url=fresh();
 s.arm(url,path.join(dir,'interrupted.docx')).then(()=>{
 const item=s.begin(url,path.join(dir,'interrupted.docx'));
 fs.writeFileSync(item.file,source);
 fs.writeSync(1,path.basename(path.dirname(item.file)));process.exit(0);
 }).catch(error=>{console.error(error);process.exit(1)});
}else{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lx-receipt-'));
 probe(dir).catch(e=>{console.error(e);process.exitCode=2})
  .finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
}
