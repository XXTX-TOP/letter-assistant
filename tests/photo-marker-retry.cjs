'use strict';
// Two isolated editor contexts share one synthetic localStorage and transaction
// fixture. Real snapshot, checksum, conflict, queue and recovery implementations.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=name=>fs.readFileSync(require.resolve('../src/'+name+'.js'),'utf8');
const kind='工作联系函',slot='text-key',id='work:'+kind,marker='bfwy.photo-drafts.1.active.'+kind;
const url='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const draft=body=>({kind,body,blocks:[{pics:[{url},{url}]}]});
const storage=new Map(),tables={heads:new Map(),text:new Map(),pictures:new Map()};
let rejectMarker=false,afterCommit,commits=0;
const localStorage={
 getItem:k=>storage.get(k)??null,removeItem:k=>storage.delete(k),
 setItem(k,v){if(k===marker&&rejectMarker)throw Error('quota');storage.set(k,v)}
};
async function transaction(keys,body,mode){
 const copy=Object.fromEntries(keys.map(k=>[k,new Map(tables[k])]));
 const store=k=>({
  get:id=>copy[k].get(id),getAll:()=>[...copy[k].values()],getKey:id=>copy[k].has(id)?id:undefined,
  put:(v,id)=>copy[k].set(id,v),delete:id=>copy[k].delete(id)
 });
 let result;
 const done=x=>{result=x};
 body(store,(value,next=done)=>next(value),done);
 if(mode==='readwrite'){
  Object.assign(tables,copy);commits++;
  const hook=afterCommit;afterCommit=null;hook?.();
 }
 return result;
}
function editor(){
 const env=vm.createContext({window:{},Blob,crypto:require('node:crypto').webcrypto,localStorage,
  dispatchRules:{ensure(ok,message){if(!ok)throw Error(message)}},projectDocs:{format:'project'},validDraft:d=>d,
  photoSource:url=>new Blob([Buffer.from(url.split(',')[1],'base64')],{type:'image/png'})});
 const filing=vm.runInContext(src('filing')+'\nfiling',env);
 filing.transaction=transaction;
 filing.url=async b=>'data:image/png;base64,'+Buffer.from(await b.arrayBuffer()).toString('base64');
 const photos=vm.runInContext(src('photo-drafts')+'\nphotoDrafts',env);
 photos.watchText(kind,slot,null);
 return photos;
}
async function check(photos,body){
 const head=tables.heads.get(id);
 assert.equal(photos.active(kind),head.revision);
 assert.equal(tables.pictures.size,1);
 assert.equal(JSON.stringify(await photos.read(id,head.revision)),JSON.stringify(draft(body)));
}
async function markerRetry(){
 const writer=editor();
 await writer.save(draft('甲'),'甲');
 const original=writer.active(kind),other=editor();
 // Sharing an active storage marker does not mean the other editor ever
 // opened the photo draft. Its paper must not supply this revision's cover.
 assert.equal(writer.ownsPhoto(kind,original),true);
 assert.equal(other.ownsPhoto(kind,original),false);
 other.bindPhoto(kind,original);
 assert.equal(other.ownsPhoto(kind,original),true);
 other.restoredLetter(false);
 assert.equal(other.ownsPhoto(kind,original),false);
 rejectMarker=true;
 await assert.rejects(writer.save(draft('乙'),'乙'),/无法标记/);
 const failed=tables.heads.get(id).revision;
 assert.notEqual(failed,original);
 assert.equal(writer.active(kind),original);
 assert.equal(writer.ownsPhoto(kind,original),false);
 assert.equal((await writer.read(id,failed)).body,'乙');
 rejectMarker=false;
 await assert.rejects(other.save(draft('另一窗'),'竞争'),/其他窗口/);
 // Even a marker pointing to this window's unpublished bytes is a change.
 storage.set(marker,failed);
 await assert.rejects(writer.save(draft('重试'),'竞争'),e=>e.name==='DraftConflict');
 storage.set(marker,original);
 assert.equal(commits,2);
 console.log('After marker refusal:',{commits,unchangedMarker:writer.active(kind)===original});
 assert.equal(await writer.save(draft('乙'),'乙'),true);
 assert.equal(writer.ownsPhoto(kind,writer.active(kind)),true);
 assert.equal(other.ownsPhoto(kind,writer.active(kind)),false);
 await check(editor(),'乙');
 await assert.rejects(other.save(draft('另一窗'),'竞争'),/其他窗口/);
 // A newer edit can arrive during the older commit. It must inherit the
 // committed base even when publishing the older startup marker fails.
 let newer;
 rejectMarker=true;
 afterCommit=()=>{newer=writer.save(draft('丁𠀀'),'丁')};
 await assert.rejects(writer.save(draft('丙'),'丙'),/无法标记/);
 rejectMarker=false;
 assert.equal(await newer,true);
 await check(editor(),'丁𠀀');
 assert.equal(commits,5);
 // A concurrent database change must also be detected when the marker
 // remains unchanged and the other editor has put back the previous head.
 const headD=tables.heads.get(id),textD=tables.text.get(id);
 rejectMarker=true;
 await assert.rejects(writer.save(draft('戊'),'戊'),/无法标记/);
 rejectMarker=false;
 const headE=tables.heads.get(id),textE=tables.text.get(id);
 tables.heads.set(id,headD);tables.text.set(id,textD);
 await assert.rejects(writer.save(draft('重试'),'竞争'),/其他窗口/);
 assert.equal(tables.text.get(id),textD);
 tables.heads.set(id,headE);tables.text.set(id,textE);
 // An explicitly replaced editor must not inherit the retry permission.
 writer.restoredLetter(false);
 await assert.rejects(writer.save(draft('切稿'),'切稿'),/其他窗口/);
 assert.equal((await writer.read(id,tables.heads.get(id).revision)).body,'戊');
 assert.equal(commits,6);
 await writer.flush();
 assert.equal(writer.busy,false);
 console.log('PASS marker retry, competing editor, queued update, reopened text and both image references');
}
module.exports=markerRetry;
if(require.main===module)markerRetry().catch(e=>{console.error(e);process.exitCode=1});
