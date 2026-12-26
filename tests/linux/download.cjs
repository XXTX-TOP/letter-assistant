'use strict';
require('../hosted-only.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const {createDownloads}=require('../../packaging/linux/download.cjs');
const root='letterapp://editor/index.html';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'synthetic-export-'));
const target=path.join(dir,'测试文件.docx');
const data=Buffer.from('synthetic word payload');
const sha=require('node:crypto').createHash('sha256').update(data).digest('hex');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'synthetic-profile-'));
const warnings=[];
const wc={getURL:()=>root,isDestroyed:()=>false,isCrashed:()=>false};
const win=Object.assign(new EventEmitter(),{webContents:wc,isDestroyed:()=>false});
let current=win;
const dialog={showSaveDialogSync:()=>target,showMessageBox:async(parent,opts)=>{
 assert.equal(parent,win);warnings.push(opts.message);
}};
const downloads=createDownloads({getPath:k=>k==='userData'?profile:dir},dialog,()=>current,root);
class Item extends EventEmitter{
 constructor(bytes=data){super();this.bytes=bytes}
 getFilename(){return '合成样本.docx'}
 getURL(){return 'blob:letterapp://editor/synthetic'}
 getReceivedBytes(){return this.bytes.length}
 getTotalBytes(){return this.bytes.length}
 setSavePath(file){this.file=file}
 getSavePath(){return this.file}
 cancel(){this.cancelled=true;this.emit('done',{},'cancelled')}
 finish(state='completed'){
  fs.writeFileSync(this.file,this.bytes);
  this.emit('done',{},state);
 }
}
function begin(item=new Item(),prevented=false,from=wc){
 const event={defaultPrevented:false,preventDefault(){this.defaultPrevented=true}};
 downloads.handle(event,item,from);
 assert.equal(event.defaultPrevented,prevented);
 if(prevented)assert.equal(item.file,undefined);
 else{
  assert.ok(downloads.busy());
  assert.equal(path.dirname(path.dirname(item.file)),dir);
  assert.notEqual(item.file,target);
  assert.equal(fs.statSync(item.file).mode&0o777,0o600);
  assert.equal(fs.statSync(path.dirname(item.file)).mode&0o777,0o700);
 }
 return item;
}
async function settled(expected){
 for(let i=0;i<1000&&downloads.busy();i++)await delay(5);
 assert.equal(downloads.busy(),false);
 assert.equal(win.listenerCount('closed'),0);
 assert.deepEqual(fs.readdirSync(dir).filter(n=>n.startsWith('.letter-export-')),[]);
 assert.equal(warnings.length,expected?1:0);
 if(expected)assert.match(warnings.shift(),expected);
}
// The UI test drives the actual picker. Here isolate the IPC boundary, URL
// ownership and the difference between a completed transfer and publication.
async function receipts(){
 const ready=[];
 const frame=wc.mainFrame={url:root,send:(key,url)=>ready.push([key,url])};
 const event={sender:wc,senderFrame:frame};
 const watch=(url,n=data.length,name='合成样本.docx')=>downloads.watch(event,url,n,sha,name);
 const choose=dialog.showSaveDialog=async(parent,opts)=>{
  assert.equal(parent,win);assert.equal(opts.defaultPath,path.join(dir,'合成样本.docx'));
  return {canceled:false,filePath:target};
 };
 const make=()=>{
  const url='blob:letterapp://editor/'+require('node:crypto').randomUUID();
  return {url,item:Object.assign(new Item(),{getURL:()=>url})};
 };
 const arm=async(entry,n)=>{
  const result=watch(entry.url,n);
  await new Promise(ok=>setImmediate(ok));
  assert.deepEqual(ready.shift(),['letter:ready',entry.url]);
  assert.equal(downloads.busy(),true);
  return {result};
 };
 const first=make();
 assert.equal(downloads.watch({...event,senderFrame:{...frame}},first.url,data.length,sha,'合成样本.docx'),'failed');
 assert.equal(downloads.watch({...event,sender:{...wc}},first.url,data.length,sha,'合成样本.docx'),'failed');
 assert.equal(watch(first.url.replace('editor/','other/')),'failed');
 assert.equal(watch(first.url+'?x'),'failed');
 assert.equal(watch(first.url,0),'failed');
 for(const invalid of [null,sha.toUpperCase(),sha+'0','0'.repeat(63),undefined]){
  assert.equal(downloads.watch(event,first.url,data.length,invalid,'合成样本.docx'),'failed');
 }
 assert.equal(ready.length,0);
 for(const name of ['../a.docx','/tmp/b.docx','c.exe','test\0.docx','file\\name.docx']){
  assert.equal(watch(first.url,data.length,name),'failed');
 }
 let finish;
 dialog.showSaveDialog=()=>new Promise(ok=>{finish=ok});
 const cancel=watch(first.url);
 assert.equal(watch(make().url),'failed');
 begin(new Item(),true); // unrelated blob must not consume the letter's receipt
 assert.ok(downloads.busy());
 begin(first.item,true);
 finish({canceled:true});
 assert.equal(await cancel,'canceled');
 assert.equal(watch(first.url),'failed');
 begin(first.item,true);
 assert.deepEqual(ready,[],'cancel must not start any download');
 const waiting=make(),late=watch(waiting.url);
 downloads.invalidate();
 finish({canceled:false,filePath:target});
 assert.equal(await late,'failed');
 await settled();
 assert.deepEqual(ready,[]);
 for(const invalid of [{canceled:false,filePath:'relative.docx'},{filePath:target},
     {canceled:false,filePath:target+'.exe'}]){
  dialog.showSaveDialog=async()=>invalid;
  assert.equal(await watch(make().url),'failed');
  assert.deepEqual(ready,[]);
 }
 dialog.showSaveDialog=choose;
 await settled();
 assert.equal(fs.existsSync(target),false);

 const old=make(),{result:stale}=await arm(old);
 downloads.invalidate();
 assert.equal(await stale,'failed');
 const changed=make(),{result:wrong}=await arm(changed,data.length+1);
 begin(old.item,true);
 begin(changed.item).finish();
 assert.equal(await wrong,'failed');
 await settled(/未能保存/);
 assert.equal(fs.existsSync(target),false);

 const swapped=make(),{result:badFrame}=await arm(swapped);
 const transfer=begin(swapped.item);
 wc.mainFrame={...frame};
 transfer.finish();
 assert.equal(await badFrame,'failed');
 await settled(/未能保存/);
 wc.mainFrame=frame;
 assert.equal(fs.existsSync(target),false);

 const last=make(),{result:saved}=await arm(last);
 const file=begin(last.item);
 begin(Object.assign(new Item(),{getURL:()=>last.url}),true);
 file.finish();
 assert.ok(!fs.existsSync(target),'done is not a publication receipt');
 assert.deepEqual(await saved,{status:'saved',name:path.basename(target),sha});
 assert.deepEqual(fs.readFileSync(target),data);
 file.emit('done',{},'cancelled');
 await settled();
 const collision=make(),{result:conflict}=await arm(collision);
 begin(collision.item).finish();
 assert.equal(await conflict,'exists');
 await settled(/同名文件已保留/);
 assert.deepEqual(fs.readFileSync(target),data);
 fs.unlinkSync(target);
 console.log('PASS top frame, once-only Word receipt, cancel, stale, size, publish and collision');
}
async function rendererReceipts(){
 // Hold the renderer at the bridge boundary. No number or archive action is
 // allowed before the receipt, and an unknown reply cannot count as success.
 const messages=[],decisions=[],events=[];
 let reply;
 const ctx={
  window:{saveLetterWord:(_url,_size,sum,name,start)=>new Promise(resolve=>{assert.equal(name,'test.docx');assert.equal(sum,sha);reply=resolve;start()})},
  document:{createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}},
  URL,revision:1,projectUI:{active:false},$:()=>({}),notify:s=>messages.push(s),getDraft:()=>({}),
  documentCheck:{record(){events.push('early number')}},
  filing:{digest:async()=>sha,prepare:()=>({}),capture(_b,_n,_r,_draft,pending){
   if(!pending)events.push('generated');
   return 'request';
  },saved(id,ok,out){
   assert.equal(id,'request');
   if(ok)assert.deepEqual({...out},{name:'chosen.docx',sha});
   else assert.equal(out,undefined);
   decisions.push(ok);
  }}
 };
 const save=require('node:vm').runInNewContext(fs.readFileSync(
  path.join(__dirname,'../../packaging/linux/word-renderer.js'),'utf8')+'\nsaveLetterWordFile',ctx);
 const approved={status:'saved',name:'chosen.docx',sha};
 for(const status of ['canceled','exists','failed',undefined,'saved',{...approved,sha:'0'.repeat(64)},
  {...approved,name:'private/path.docx'},{status:'saved'},approved]){
  reply=null;
  const job=save(new Blob([data]),'test.docx',{seq:'123'},1);
  assert.deepEqual(decisions,[]);assert.deepEqual(messages,[]);
  await new Promise(ok=>setImmediate(ok));
  assert.equal(typeof reply,'function');reply(status);
  await job;
  assert.deepEqual(decisions.splice(0),[status===approved]);
  assert.match(messages.shift(),status===approved?/已保存/:/未登记发文号/);
 }
 assert.deepEqual(events,[]);
}
async function test(){
 await receipts();
 await rendererReceipts();
 begin(new Item(),true,{...wc});
 begin(Object.assign(new Item(),{getURL:()=>'data:mock'}),true);
 const original=dialog.showSaveDialogSync;
 for(const bad of [undefined,'./relative','/bad\0file']){
  dialog.showSaveDialogSync=()=>bad;
  begin(new Item(),true);
 }
 dialog.showSaveDialogSync=()=>{begin(new Item(),true);return undefined};
 begin(new Item(),true);
 dialog.showSaveDialogSync=()=>{current=null;return target};
 begin(new Item(),true);current=win;dialog.showSaveDialogSync=original;
 await settled();
 begin(Object.assign(new Item(),{setSavePath(){throw Error('chooser aborted')}}),true);
 await settled(/未能保存/);
 for(const state of ['interrupted','cancelled']){
  const item=begin();
  fs.writeFileSync(item.file+'.crdownload','partial');
  item.finish(state);
  await settled(state==='interrupted'?/未能保存/:null);
  assert.equal(fs.existsSync(target),false);
 }
 const short=begin();
 short.getTotalBytes=()=>data.length+1;
 short.finish();
 await settled(/未能保存/);
 const changed=begin();
 changed.finish();current=null;
 await settled(/未能保存/);current=win;
 const forced=begin();
 current=null;win.emit('closed');
 assert.equal(forced.cancelled,true);
 forced.emit('done',{},'completed');
 await settled();current=win;
 assert.deepEqual(fs.readdirSync(dir),[]);
 console.log('PASS synthetic invalid origin, chooser cancel/reentry, interrupted, short, stale and closed download cleanup');

 const other=Buffer.from('other writer');
 const first=begin(),second=begin(new Item(other));
 assert.notEqual(first.file,second.file);
 first.finish();second.finish();
 await settled(/同名文件已保留/);
 const winner=fs.readFileSync(target);
 assert.ok(winner.equals(data)||winner.equals(other));
 assert.equal(fs.statSync(target).mode&0o777,0o600);
 begin().finish();
 await settled(/同名文件已保留/);
 assert.deepEqual(fs.readFileSync(target),winner);
 fs.unlinkSync(target);
 const late=begin();
 fs.writeFileSync(target,other,{flag:'wx'});
 late.finish();
 await settled(/同名文件已保留/);
 assert.deepEqual(fs.readFileSync(target),other);
 fs.unlinkSync(target);
 const dangling=begin();
 fs.symlinkSync('absent',target);
 dangling.finish();
 await settled(/同名文件已保留/);
 assert.equal(fs.readlinkSync(target),'absent');
 assert.equal(fs.existsSync(path.join(dir,'absent')),false);
 fs.unlinkSync(target);
 const unsupported=begin(),link=fs.linkSync;
 try{
  fs.linkSync=()=>{throw Object.assign(Error('no hard links'),{code:'EOPNOTSUPP'})};
  unsupported.finish();await settled(/未能保存/);
 }finally{fs.linkSync=link}
 assert.deepEqual(fs.readdirSync(dir),[]);
 const retry=begin();
 retry.finish();
 await settled();
 assert.deepEqual(fs.readFileSync(target),data);
 console.log('PASS concurrent, existing, late and symlink collisions, no hard-link fallback, clean retry');
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 fs.rmSync(dir,{recursive:true,force:true});
 fs.rmSync(profile,{recursive:true,force:true});
});
