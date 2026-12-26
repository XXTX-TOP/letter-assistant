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
const warnings=[];
const wc={getURL:()=>root,isDestroyed:()=>false,isCrashed:()=>false};
const win=Object.assign(new EventEmitter(),{webContents:wc,isDestroyed:()=>false});
let current=win;
const dialog={showSaveDialogSync:()=>target,showMessageBox:async(parent,opts)=>{
 assert.equal(parent,win);warnings.push(opts.message);
}};
const downloads=createDownloads({getPath:()=>dir},dialog,()=>current,root);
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
async function test(){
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
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
